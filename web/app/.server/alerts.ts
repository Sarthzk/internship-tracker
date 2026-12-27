import { and, asc, eq, gt, gte, isNotNull, or, type SQL, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Listing } from "~/lib/listing";
import type { Db } from "./db";
import { chunk, fromRow } from "./ingest";
import { account, listings, notification, pass, profile, user, watch } from "./schema";

/* Alerts run on Cloudflare Queues. Ingest queues one "match" message per 100 new listings. Each match
 * message handles one page of subscribers, queues "send" messages for them, then queues the next page.
 * Sizes keep one invocation inside Workers Free: 50 external calls and 50 D1 queries. The consumer must
 * take one message per invocation (max_batch_size 1). */
export const DAILY_LIMIT = 20;
export const SUBSCRIBERS_PER_PAGE = 100;
export const PER_MESSAGE = 15; // at most 3 D1 queries per alert, plus 1
const LISTINGS_PER_MATCH = 100;
const SEND_BATCH = 25; // sendBatch takes 256 KB
const MAX_DELAY_S = 24 * 3600; // Queues limit

/** `watch`: the company is watched; "only" when the profile alone would not have sent it. */
export type Alert = { userId: string; chatId: string; listingId: string; watch?: "also" | "only" };
/** The pass launch switch (`passMode`). Once "on", alerts go to pass holders only. */
export type Mode = "off" | "admin" | "on";
export type AlertJob =
	{ kind: "match"; ids: string[]; after: string } | { kind: "send"; alerts: Alert[] };
type AlertQueue = {
	send(body: AlertJob): Promise<unknown>;
	sendBatch(messages: { body: AlertJob }[]): Promise<unknown>;
};

export type Subscriber = {
	userId: string;
	chatId: string;
	gradYear: number | null;
	cities: string[];
	categories: string[];
};

/** Does a listing fit a subscriber's profile? Empty preferences mean "anything". A listing that does not
 *  state its batch is never held back for it (we never guess), one that states other batches is. */
export function matches(l: Listing, s: Subscriber): boolean {
	if (s.categories.length && !s.categories.includes(l.category)) return false;
	if (s.cities.length) {
		const here =
			l.cities.some((c) => s.cities.includes(c)) || (l.is_remote && s.cities.includes("Remote"));
		if (!here) return false;
	}
	if (s.gradYear && l.batches.length && !l.batches.includes(s.gradYear)) return false;
	return true;
}

/** `holder`: has a pass (admins once the switch is not "off"), so watched companies count. */
async function subscribers(db: Db, after: string, mode: Mode) {
	const rows = await db
		.select({
			userId: profile.userId,
			chatId: account.accountId,
			gradYear: profile.gradYear,
			cities: profile.cities,
			categories: profile.categories,
			role: user.role,
			passUser: pass.userId,
		})
		.from(profile)
		.innerJoin(account, and(eq(account.userId, profile.userId), eq(account.providerId, "telegram")))
		.innerJoin(user, eq(user.id, profile.userId))
		.leftJoin(pass, and(eq(pass.userId, profile.userId), gt(pass.endsAt, new Date())))
		.where(
			and(
				eq(profile.alertsOn, true),
				gt(profile.userId, after),
				mode === "on" ? or(eq(user.role, "admin"), isNotNull(pass.userId)) : undefined,
			),
		)
		.orderBy(asc(profile.userId))
		.limit(SUBSCRIBERS_PER_PAGE);
	return rows.map(({ role, passUser, ...r }) => ({
		...r,
		cities: JSON.parse(r.cities) as string[],
		categories: JSON.parse(r.categories) as string[],
		holder: passUser !== null || (role === "admin" && mode !== "off"),
	}));
}

/** `column in (values)` with one bound parameter: D1 allows only 100 per query. */
const among = (column: SQL | SQLiteColumn, values: string[]) =>
	sql`${column} in (select value from json_each(${JSON.stringify(values)}))`;

/** Read from the table, not the cached public copy, which can be a minute old and miss new listings. */
async function openListings(db: Db, ids: string[]): Promise<Listing[]> {
	const rows = await db
		.select()
		.from(listings)
		.where(and(among(listings.id, ids), eq(listings.status, "open"), eq(listings.hidden, false)));
	return rows.map(fromRow);
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function formatAlert(l: Listing, watched = false): string {
	const where = l.cities.length ? l.cities.join(", ") : "India";
	const why = watched ? `You watch ${esc(l.company)}\n` : "";
	return `${why}<b>${esc(l.title)}</b>\n${esc(l.company)} · ${esc(where)}\n${l.url}`;
}

/** "failed" is worth retrying, "rejected" is not. */
export type SendResult = "ok" | "blocked" | "rejected" | "failed" | { retryAfter: number };
export type Send = (chatId: string, html: string) => Promise<SendResult>;

/** Telegram Bot API sender. The token is in the URL path, so nothing here may log the URL or the error. */
export function telegramSender(token: string): Send {
	return async (chatId, html) => {
		try {
			const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					chat_id: chatId,
					text: html,
					parse_mode: "HTML",
					disable_web_page_preview: true,
				}),
				signal: AbortSignal.timeout(10_000),
			});
			if (res.status === 429) {
				const body = (await res.json()) as { parameters?: { retry_after?: number } };
				const seconds = Number(body.parameters?.retry_after);
				return seconds > 0 ? { retryAfter: seconds } : "failed";
			}
			await res.body?.cancel();
			if (res.ok) return "ok";
			if (res.status === 403) return "blocked";
			return res.status === 400 ? "rejected" : "failed";
		} catch {
			return "failed";
		}
	};
}

/** Queue the matching of new listings against every subscriber. */
export async function enqueueAlerts(queue: AlertQueue, newIds: string[]): Promise<void> {
	for (const ids of chunk(newIds, LISTINGS_PER_MATCH)) {
		await queue.send({ kind: "match", ids, after: "" });
	}
}

async function matchPage(db: Db, queue: AlertQueue, ids: string[], after: string, mode: Mode) {
	const fresh = await openListings(db, ids);
	const subs = fresh.length ? await subscribers(db, after, mode) : [];
	const last = subs.at(-1);
	if (!last) return;
	const already = await db
		.select({ userId: notification.userId, listingId: notification.listingId })
		.from(notification)
		.where(
			and(
				among(
					notification.userId,
					subs.map((s) => s.userId),
				),
				among(sql`${notification.listingId}`, ids),
			),
		);
	const done = new Set(already.map((r) => `${r.userId} ${r.listingId}`));
	const holders = subs.filter((s) => s.holder).map((s) => s.userId);
	const watches = holders.length
		? await db
				.select({ userId: watch.userId, slug: watch.companySlug })
				.from(watch)
				.where(
					and(
						among(watch.userId, holders),
						among(
							watch.companySlug,
							fresh.map((l) => l.company_slug),
						),
					),
				)
		: [];
	const watched = new Set(watches.map((w) => `${w.userId} ${w.slug}`));
	const alerts = subs.flatMap((s) =>
		fresh
			.flatMap((l): Alert[] => {
				if (done.has(`${s.userId} ${l.id}`)) return [];
				const fits = matches(l, s);
				// A watched company ignores cities and role types, but never a stated batch.
				const wanted =
					watched.has(`${s.userId} ${l.company_slug}`) &&
					matches(l, { ...s, cities: [], categories: [] });
				if (!fits && !wanted) return [];
				const a: Alert = { userId: s.userId, chatId: s.chatId, listingId: l.id };
				return [wanted ? { ...a, watch: fits ? "also" : "only" } : a];
			})
			// Watched roles first, for when the day's limit runs short.
			.sort((a, b) => Number(Boolean(b.watch)) - Number(Boolean(a.watch)))
			.slice(0, DAILY_LIMIT),
	);
	const messages = chunk(alerts, PER_MESSAGE).map((a) => ({
		body: { kind: "send" as const, alerts: a },
	}));
	for (const part of chunk(messages, SEND_BATCH)) await queue.sendBatch(part);
	// Last, so a retry of this page does not start the following pages twice.
	if (subs.length === SUBSCRIBERS_PER_PAGE) {
		await queue.send({ kind: "match", ids, after: last.userId });
	}
}

/** Take the unique (user, listing) row before sending. One statement checks everything, so a duplicate
 *  delivery, a user over the daily limit and a user who turned alerts off all get nothing. */
async function claim(db: Db, a: Alert, now: Date, mode: Mode): Promise<boolean> {
	const holder = sql`(exists (select 1 from pass where user_id = ${a.userId} and ends_at > ${now.getTime()})
		or exists (select 1 from user where id = ${a.userId} and role = 'admin' and ${mode !== "off"}))`;
	const watching = sql`exists (select 1 from watch join listings using (company_slug)
		where watch.user_id = ${a.userId} and listings.id = ${a.listingId})`;
	const allowed =
		a.watch === "only" ? sql`${holder} and ${watching}` : mode === "on" ? holder : sql`1`;
	const since = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
	const today = db
		.select({ n: sql`count(*)` })
		.from(notification)
		.where(and(eq(notification.userId, a.userId), gte(notification.sentAt, since)));
	const rows = await db.all(sql`
		insert into notification (user_id, listing_id, sent_at)
		select ${a.userId}, ${a.listingId}, ${now.toISOString()}
		where exists (select 1 from profile where user_id = ${a.userId} and alerts_on = 1)
			and ${allowed}
			and (${today}) < ${DAILY_LIMIT}
		on conflict do nothing
		returning listing_id`);
	return rows.length > 0;
}

const release = (db: Db, a: Alert) =>
	db
		.delete(notification)
		.where(and(eq(notification.userId, a.userId), eq(notification.listingId, a.listingId)));

/** Returns null when finished, or what to wait before trying the rest again. */
async function sendPage(
	db: Db,
	alerts: Alert[],
	send: Send,
	mode: Mode,
): Promise<SendResult | null> {
	const open = await openListings(
		db,
		alerts.map((a) => a.listingId),
	);
	const byId = new Map(open.map((l) => [l.id, l]));
	let again: SendResult | null = null;
	for (const a of alerts) {
		const listing = byId.get(a.listingId);
		if (!listing || !(await claim(db, a, new Date(), mode))) continue;
		// If the Worker dies between claim and release, this one alert is lost. The other order would
		// repeat it on every retry while D1 refuses writes.
		const result = await send(a.chatId, formatAlert(listing, Boolean(a.watch)));
		if (result === "ok") continue;
		await release(db, a);
		// The user stopped the bot: turn their alerts off instead of failing every time.
		if (result === "blocked") await setAlerts(db, a.userId, false);
		else if (result === "rejected") console.error(JSON.stringify({ event: "alert_rejected" }));
		else again = result;
		if (typeof result === "object") break; // 429: more calls now only make the wait longer
	}
	return again;
}

/** Queue consumer. Finished messages are acknowledged; the rest come back later, and after `max_retries`
 *  go to the dead-letter queue. */
export async function consumeAlerts(
	messages: readonly Pick<Message<AlertJob>, "body" | "attempts" | "ack" | "retry">[],
	{ db, queue, send, mode = "off" }: { db: Db; queue: AlertQueue; send: Send; mode?: Mode },
): Promise<void> {
	for (const m of messages) {
		let again: SendResult | null = null;
		let error: string | undefined;
		try {
			if (m.body.kind === "match") await matchPage(db, queue, m.body.ids, m.body.after, mode);
			else again = await sendPage(db, m.body.alerts, send, mode);
		} catch (e) {
			again = "failed";
			error = String((e as Error).cause ?? e); // Drizzle's own message holds the user ids
		}
		if (again === null) {
			m.ack();
			continue;
		}
		const wait = typeof again === "object" ? again.retryAfter : 30 * 2 ** (m.attempts - 1);
		const delaySeconds = Math.min(wait, typeof again === "object" ? MAX_DELAY_S : 3600);
		console.error(
			JSON.stringify({
				event: "alerts_retry",
				kind: m.body.kind,
				attempts: m.attempts,
				delaySeconds,
				error,
			}),
		);
		m.retry({ delaySeconds });
	}
}

export async function setAlerts(db: Db, userId: string, on: boolean): Promise<boolean> {
	const res = await db
		.update(profile)
		.set({ alertsOn: on })
		.where(eq(profile.userId, userId))
		.returning({ id: profile.userId });
	return res.length > 0;
}

export async function hasTelegram(db: Db, userId: string): Promise<boolean> {
	const r = await db
		.select({ id: account.id })
		.from(account)
		.where(and(eq(account.userId, userId), eq(account.providerId, "telegram")));
	return r.length > 0;
}

export async function alertsOn(db: Db, userId: string): Promise<boolean> {
	const [r] = await db
		.select({ on: profile.alertsOn })
		.from(profile)
		.where(eq(profile.userId, userId));
	return r?.on ?? false;
}
