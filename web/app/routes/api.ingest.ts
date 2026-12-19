import { sendAlerts, telegramSender } from "~/.server/alerts";
import { getDb } from "~/.server/db";
import { notifyHub } from "~/.server/hub";
import { applyIngest, IngestRefused, readListings } from "~/.server/ingest";
import { verifySignature } from "~/.server/signature";
import { ingestSchema } from "~/lib/listing";
import type { Route } from "./+types/api.ingest";

const MAX_BODY_BYTES = 6 * 1024 * 1024;

/** Written only by the tracker workflow (tracker/publish.py): signed, fresh, validated. */
export async function action({ request, context }: Route.ActionArgs) {
	if (request.method !== "POST") return new Response(null, { status: 405 });
	const { env } = context.cloudflare;
	const body = await request.text();
	if (body.length > MAX_BODY_BYTES) return new Response("payload too large", { status: 413 });
	const ok = await verifySignature(
		env.INGEST_SECRET,
		request.headers.get("X-Timestamp"),
		request.headers.get("X-Signature"),
		body,
	);
	if (!ok) return new Response("unauthorized", { status: 401 });

	let json: unknown;
	try {
		json = JSON.parse(body);
	} catch {
		return new Response("bad json", { status: 400 });
	}
	const parsed = ingestSchema.safeParse(json);
	if (!parsed.success) {
		return Response.json(
			{ error: "invalid payload", issues: parsed.error.issues.slice(0, 5) },
			{ status: 400 },
		);
	}
	try {
		const result = await applyIngest(getDb(env.DB), parsed.data);
		notifyHub(env, context.cloudflare.ctx, result.newIds.length);
		if (result.newIds.length && env.TELEGRAM_LOGIN_BOT_TOKEN) {
			const ids = new Set(result.newIds);
			const db = getDb(env.DB);
			const token = env.TELEGRAM_LOGIN_BOT_TOKEN;
			context.cloudflare.ctx?.waitUntil(
				readListings(db)
					.then((all) =>
						sendAlerts(
							db,
							all.filter((l) => ids.has(l.id) && l.status === "open"),
							telegramSender(token),
						),
					)
					.catch(() => {}),
			);
		}
		return Response.json({ ok: true, ...result, newIds: undefined, new: result.newIds.length });
	} catch (error) {
		if (error instanceof IngestRefused)
			return Response.json({ error: error.message }, { status: 409 });
		throw error;
	}
}
