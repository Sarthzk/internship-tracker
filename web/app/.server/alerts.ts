import { and, eq, gte, inArray } from "drizzle-orm";
import type { Listing } from "~/lib/listing";
import type { Db } from "./db";
import { account, notification, profile } from "./schema";

export const DAILY_LIMIT = 20;
export const MAX_PER_RUN = 200; // total messages one ingest may send (Worker subrequest budget)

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

export async function subscribers(db: Db): Promise<Subscriber[]> {
	const rows = await db
		.select({
			userId: profile.userId,
			chatId: account.accountId,
			gradYear: profile.gradYear,
			cities: profile.cities,
			categories: profile.categories,
		})
		.from(profile)
		.innerJoin(account, and(eq(account.userId, profile.userId), eq(account.providerId, "telegram")))
		.where(eq(profile.alertsOn, true));
	return rows.map((r) => ({
		...r,
		cities: JSON.parse(r.cities),
		categories: JSON.parse(r.categories),
	}));
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function formatAlert(l: Listing): string {
	const where = l.cities.length ? l.cities.join(", ") : "India";
	return `<b>${esc(l.title)}</b>\n${esc(l.company)} · ${esc(where)}\n${l.url}`;
}

export type Send = (chatId: string, html: string) => Promise<"ok" | "blocked" | "failed">;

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
			});
			if (res.ok) return "ok";
			return res.status === 403 ? "blocked" : "failed";
		} catch {
			return "failed";
		}
	};
}

/** Send each new listing once to every matching subscriber, within the daily limit.
 *  A row is recorded only after Telegram accepted the message. A failed send is not retried (the listing
 *  is no longer "new" at the next ingest): alerts are best effort, the website is the record. */
export async function sendAlerts(
	db: Db,
	fresh: Listing[],
	send: Send,
	now = new Date(),
): Promise<{ sent: number; skipped: number; disabled: number }> {
	const out = { sent: 0, skipped: 0, disabled: 0 };
	if (!fresh.length) return out;
	const since = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
	for (const sub of await subscribers(db)) {
		const mine = fresh.filter((l) => matches(l, sub));
		if (!mine.length) continue;
		const already = await db
			.select({ listingId: notification.listingId, sentAt: notification.sentAt })
			.from(notification)
			.where(
				and(
					eq(notification.userId, sub.userId),
					inArray(
						notification.listingId,
						mine.map((l) => l.id),
					),
				),
			);
		const done = new Set(already.map((r) => r.listingId));
		const today = (
			await db
				.select({ id: notification.listingId })
				.from(notification)
				.where(and(eq(notification.userId, sub.userId), gte(notification.sentAt, since)))
		).length;
		let budget = DAILY_LIMIT - today;
		for (const l of mine) {
			if (done.has(l.id)) continue;
			if (budget <= 0 || out.sent >= MAX_PER_RUN) {
				out.skipped++;
				continue;
			}
			const result = await send(sub.chatId, formatAlert(l));
			if (result === "ok") {
				await db
					.insert(notification)
					.values({ userId: sub.userId, listingId: l.id, sentAt: now.toISOString() })
					.onConflictDoNothing();
				budget--;
				out.sent++;
			} else if (result === "blocked") {
				// The user stopped the bot: turn their alerts off instead of failing every time.
				await db.update(profile).set({ alertsOn: false }).where(eq(profile.userId, sub.userId));
				out.disabled++;
				break;
			} else {
				out.skipped++;
			}
		}
	}
	return out;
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
