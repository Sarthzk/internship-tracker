import { and, asc, eq, gte, lt, sql } from "drizzle-orm";
import { SITE_NAME, SITE_URL } from "~/lib/site";
import { matches, type Subscriber } from "./alerts";
import type { Db } from "./db";
import { fromRow } from "./ingest";
import { listings, profile, user } from "./schema";
import { sign, verifySignature } from "./signature";

/* The daily email: once a day, one Resend batch call with the roles of the last 24 hours that fit each
 * subscriber. shortcut: Resend's free plan sends 100 a day, so there are 100 places; page the batches
 * once on a plan that sends more. */
export const EMAIL_PLACES = 100;
const MAX_ROLES = 20;
const FROM = `${SITE_NAME} <daily@zeroyoe.app>`;

export type DigestJob = { kind: "digest"; until: string };
type Listing = ReturnType<typeof fromRow>;

/** Telegram sign-ins have a made-up address, and an unproven one could be somebody else's. */
export const canEmail = (u: { email: string; emailVerified: boolean }) =>
	u.emailVerified && !u.email.endsWith(".invalid");

export async function emailOn(db: Db, userId: string): Promise<boolean> {
	const [r] = await db
		.select({ on: profile.emailOn })
		.from(profile)
		.where(eq(profile.userId, userId));
	return r?.on ?? false;
}

/** False when it could not be switched on: no saved profile, or every place is taken. */
export async function setEmail(db: Db, userId: string, on: boolean): Promise<boolean> {
	const room = on
		? sql`(select count(*) from profile where email_on = 1 and user_id <> ${userId}) < ${EMAIL_PLACES}`
		: undefined;
	const res = await db
		.update(profile)
		.set({ emailOn: on })
		.where(and(eq(profile.userId, userId), room))
		.returning({ id: profile.userId });
	return res.length > 0;
}

const signed = (userId: string) => `unsubscribe:${userId}`;

export const unsubscribeLink = async (secret: string, userId: string) =>
	`${SITE_URL}/unsubscribe?${new URLSearchParams({ u: userId, s: await sign(secret, 0, signed(userId)) })}`;

/** The link never expires: an old email must still be able to stop the emails. */
export const validUnsubscribe = (secret: string, userId: string, signature: string) =>
	verifySignature(secret, "0", signature, signed(userId), 0);

const esc = (t: string) =>
	t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function digestEmail(to: string, roles: Listing[], stop: string) {
	const rows = roles
		.slice(0, MAX_ROLES)
		.map(
			(l) =>
				`<p><a href="${esc(l.url)}"><strong>${esc(l.title)}</strong></a><br>${esc(l.company)}, ${esc(l.cities.join(", ") || "India")}</p>`,
		)
		.join("");
	const count = `${roles.length} new internship${roles.length === 1 ? "" : "s"}`;
	return {
		from: FROM,
		to: [to],
		subject: `${count} for you`,
		html: `<p><img src="${SITE_URL}/icon-192.png" width="40" height="40" alt="${SITE_NAME}"></p><h2>${count} for you</h2>${rows}<p><a href="${SITE_URL}/internships?sort=match">See them on ${SITE_NAME}</a></p><p><small>You turned on the daily email. <a href="${esc(stop)}">Stop these emails</a>.</small></p>`,
		headers: {
			"List-Unsubscribe": `<${stop}>`,
			"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
		},
	};
}

async function buildBatch(db: Db, until: string, secret: string) {
	const since = new Date(Date.parse(until) - 24 * 3600 * 1000).toISOString();
	// Compared to the second: the tracker writes "+00:00" where JavaScript writes ".000Z".
	const seen = sql`substr(${listings.firstSeen}, 1, 19)`;
	const fresh = (
		await db
			.select()
			.from(listings)
			.where(
				and(
					eq(listings.status, "open"),
					eq(listings.hidden, false),
					gte(seen, since.slice(0, 19)),
					lt(seen, until.slice(0, 19)),
				),
			)
	).map(fromRow);
	if (!fresh.length) return [];
	const subs = await db
		.select({
			userId: profile.userId,
			email: user.email,
			emailVerified: user.emailVerified,
			gradYear: profile.gradYear,
			cities: profile.cities,
			categories: profile.categories,
		})
		.from(profile)
		.innerJoin(user, eq(user.id, profile.userId))
		.where(eq(profile.emailOn, true))
		.orderBy(asc(profile.userId))
		.limit(EMAIL_PLACES);
	const batch = [];
	for (const s of subs.filter(canEmail)) {
		const wanted: Subscriber = {
			userId: s.userId,
			chatId: "",
			gradYear: s.gradYear,
			cities: JSON.parse(s.cities),
			categories: JSON.parse(s.categories),
		};
		const roles = fresh.filter((l) => matches(l, wanted));
		if (roles.length)
			batch.push(digestEmail(s.email, roles, await unsubscribeLink(secret, s.userId)));
	}
	return batch;
}

/** "retry" for trouble that may pass. Never logs addresses or the key. */
export async function sendDigest(
	db: Db,
	{ until }: DigestJob,
	{ apiKey, secret }: { apiKey: string; secret: string },
	post: typeof fetch = fetch,
): Promise<"done" | "retry"> {
	const batch = await buildBatch(db, until, secret);
	if (!batch.length) return "done";
	const res = await post("https://api.resend.com/emails/batch", {
		method: "POST",
		headers: {
			Authorization: `Bearer ${apiKey}`,
			"Content-Type": "application/json",
			// A retry after a lost answer must not send the day twice.
			"Idempotency-Key": `digest-${until.slice(0, 10)}`,
		},
		body: JSON.stringify(batch),
		signal: AbortSignal.timeout(10_000),
	});
	await res.body?.cancel();
	const event = { event: "digest_sent", emails: batch.length, status: res.status };
	if (res.ok) console.log(JSON.stringify(event));
	else console.error(JSON.stringify({ ...event, event: "digest_failed" }));
	return res.status === 429 || res.status >= 500 ? "retry" : "done";
}
