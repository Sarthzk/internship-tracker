import { and, count, eq, inArray, max, sql } from "drizzle-orm";
import type { Db } from "./db";
import { account, freeKitUse, kit, user } from "./schema";
import { sign } from "./signature";

/* Deleting an account removes its kits, which would hand the free ones out again. So deletion leaves
 * one thing behind: how many were used, under a keyed hash of each way of signing in. No name, email
 * or resume. shortcut: a different Google or Telegram account still starts fresh. */

/** Hashes of every sign-in this account has, plus its address when a provider has proven it. */
async function identities(db: Db, secret: string, userId: string): Promise<string[]> {
	const [who] = await db
		.select({ email: user.email, verified: user.emailVerified })
		.from(user)
		.where(eq(user.id, userId));
	const logins = await db
		.select({ provider: account.providerId, id: account.accountId })
		.from(account)
		.where(eq(account.userId, userId));
	const names = logins.map((l) => `${l.provider}:${l.id}`);
	if (who?.verified && !who.email.endsWith(".invalid"))
		names.push(`email:${who.email.toLowerCase()}`);
	// Changing BETTER_AUTH_SECRET forgets these records.
	return Promise.all(names.map((n) => sign(secret, 0, `free-kits:${n}`)));
}

/** A sign-in was added: take over what it had used on a deleted account. */
export async function restoreFreeKits(db: Db, secret: string, userId: string) {
	const ids = await identities(db, secret, userId);
	if (!ids.length) return;
	const [before] = await db
		.select({ used: max(freeKitUse.used) })
		.from(freeKitUse)
		.where(inArray(freeKitUse.identity, ids));
	if (before?.used)
		await db
			.update(user)
			.set({ freeKitsBefore: sql`max(${user.freeKitsBefore}, ${before.used})` })
			.where(eq(user.id, userId));
}

/** The account is about to be deleted. */
export async function rememberFreeKits(db: Db, secret: string, userId: string) {
	const [[own], [who]] = await Promise.all([
		db
			.select({ n: count() })
			.from(kit)
			.where(and(eq(kit.userId, userId), eq(kit.onPass, false))),
		db.select({ before: user.freeKitsBefore }).from(user).where(eq(user.id, userId)),
	]);
	const used = (own?.n ?? 0) + (who?.before ?? 0);
	if (!used) return;
	for (const identity of await identities(db, secret, userId))
		await db
			.insert(freeKitUse)
			.values({ identity, used })
			.onConflictDoUpdate({
				target: freeKitUse.identity,
				set: { used: sql`max(${freeKitUse.used}, ${used})` },
			});
}
