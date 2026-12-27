import { and, asc, eq, sql } from "drizzle-orm";
import { type Send, telegramSender } from "./alerts";
import type { Db } from "./db";
import { limits } from "./plan";
import { account, watch } from "./schema";

/* Company watch: a pass holder is told about every new role at these companies. */

export const listWatches = (db: Db, userId: string) =>
	db
		.select({ slug: watch.companySlug, company: watch.company })
		.from(watch)
		.where(eq(watch.userId, userId))
		.orderBy(asc(watch.company));

/** The limit, the pass and that we track the company are checked in the statement that adds it.
 *  False when nothing was added and it was not already watched. */
export async function addWatch(db: Db, user: { id: string; role: string }, slug: string) {
	const now = Date.now();
	const added = await db.all(sql`
		insert into watch (user_id, company_slug, company, created_at)
		select ${user.id}, company_slug, company, ${now} from listings
		where company_slug = ${slug}
			and (select count(*) from watch where user_id = ${user.id}) < ${limits(true).watches}
			and ${
				user.role === "admin"
					? sql`1`
					: sql`exists (select 1 from pass where user_id = ${user.id} and ends_at > ${now})`
			}
		limit 1
		on conflict do nothing
		returning company_slug`);
	if (added.length) return true;
	return (await listWatches(db, user.id)).some((w) => w.slug === slug);
}

export const removeWatch = (db: Db, userId: string, slug: string) =>
	db.delete(watch).where(and(eq(watch.userId, userId), eq(watch.companySlug, slug)));

export type TestResult = "sent" | "connect" | "start" | "later";

/** A message the student asks for, to check the bot can reach them. */
export async function sendTest(
	db: Db,
	userId: string,
	token: string,
	send: Send = telegramSender(token),
): Promise<TestResult> {
	const [telegram] = await db
		.select({ chatId: account.accountId })
		.from(account)
		.where(and(eq(account.userId, userId), eq(account.providerId, "telegram")));
	if (!telegram) return "connect";
	const result = await send(
		telegram.chatId,
		"This is your ZeroYOE test message. Alerts can reach you.",
	);
	if (result === "ok") return "sent";
	// Blocked, or the bot has never been started.
	return result === "blocked" || result === "rejected" ? "start" : "later";
}
