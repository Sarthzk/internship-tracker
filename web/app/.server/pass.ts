import { and, asc, eq, gt, like, lte, or } from "drizzle-orm";
import type { Db } from "./db";
import { pass, passInterest, user } from "./schema";

/** "Tell me when it opens": one row per student, however often they press. */
export const askForPass = (db: Db, userId: string) =>
	db.insert(passInterest).values({ userId, createdAt: new Date() }).onConflictDoNothing();

export async function wantsPass(db: Db, userId: string): Promise<boolean> {
	const rows = await db.select().from(passInterest).where(eq(passInterest.userId, userId));
	return rows.length > 0;
}

/** Admin: accounts matching the search by name or email; with no search, everyone holding a pass. */
export function passAccounts(db: Db, q: string, now = Date.now()) {
	// "_" stays: it is common in addresses, and as a wildcard it still matches itself.
	const term = `%${q.replace(/%/g, "")}%`;
	return db
		.select({
			id: user.id,
			name: user.name,
			email: user.email,
			endsAt: pass.endsAt,
			source: pass.source,
		})
		.from(user)
		.leftJoin(pass, eq(pass.userId, user.id))
		.where(q ? or(like(user.email, term), like(user.name, term)) : gt(pass.endsAt, new Date(now)))
		.orderBy(asc(pass.endsAt), asc(user.name))
		.limit(40);
}

/** Admin: a free pass from now. A paid pass that is still running is never overwritten. */
export async function givePass(db: Db, userId: string, days: number, now = Date.now()) {
	const v = {
		endsAt: new Date(now + days * 24 * 3600_000),
		source: "gift" as const,
		updatedAt: new Date(now),
	};
	await db
		.insert(pass)
		.values({ userId, ...v, createdAt: new Date(now) })
		.onConflictDoUpdate({
			target: pass.userId,
			set: v,
			setWhere: or(eq(pass.source, "gift"), lte(pass.endsAt, new Date(now))),
		});
}

/** Admin: end a gifted pass now.
 *  shortcut: gifts only; ending a paid pass must also stop its billing (payments work). */
export async function endPass(db: Db, userId: string, now = Date.now()) {
	await db
		.update(pass)
		.set({ endsAt: new Date(now), updatedAt: new Date(now) })
		.where(and(eq(pass.userId, userId), eq(pass.source, "gift"), gt(pass.endsAt, new Date(now))));
}

export const getPass = async (db: Db, userId: string) =>
	(await db.select().from(pass).where(eq(pass.userId, userId)))[0] ?? null;
