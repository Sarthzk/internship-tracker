import { getDb } from "~/.server/db";
import { readPublished } from "~/.server/ingest";
import type { Route } from "./+types/readyz";

const STALE_AFTER_MS = 2 * 3_600_000;

/** For an uptime monitor: 503 when the site runs on its fallback or the tracker stopped delivering. */
export async function loader({ context }: Route.LoaderArgs) {
	const { source, at } = await readPublished(getDb(context.cloudflare.env.DB));
	const fresh = at !== null && Date.now() - Date.parse(at) < STALE_AFTER_MS;
	const ok = source === "d1" && fresh;
	return Response.json(
		{ ok, source, lastIngest: at },
		{ status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
	);
}
