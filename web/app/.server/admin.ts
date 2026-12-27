import { count, countDistinct, desc, eq, isNotNull, like, or, sql } from "drizzle-orm";
import { data } from "react-router";
import { getUser } from "./auth";
import type { Db } from "./db";
import { canEmail } from "./digest";
import { refreshSnapshot } from "./ingest";
import { ingestLog, kit, listings, passInterest, resume, trackerHealth, user } from "./schema";
import { waitlistCount } from "./waitlist";

/** Admin gate for every admin loader and action. Anyone else gets a plain 404 so the area is not advertised. */
export function assertAdmin<T extends { role: string }>(u: T | null): T {
	if (!u || u.role !== "admin") throw data("Not found", { status: 404 });
	return u;
}

export async function requireAdmin(request: Request, env: Env) {
	return assertAdmin(await getUser(request, env));
}

export async function adminOverview(db: Db) {
	const [health, log, users, open, waiting, resumes, kits, pass] = await Promise.all([
		db.select().from(trackerHealth).orderBy(desc(trackerHealth.consecutiveFailures)),
		db.select().from(ingestLog).orderBy(desc(ingestLog.id)).limit(30),
		db.select({ n: count() }).from(user),
		db.select({ n: count() }).from(listings).where(eq(listings.status, "open")),
		waitlistCount(db),
		db.select({ n: count() }).from(resume),
		db
			.select({ n: count(), students: countDistinct(kit.userId) })
			.from(kit)
			.where(isNotNull(kit.result)),
		db.select({ n: count() }).from(passInterest),
	]);
	const failing = health.filter((h) => h.consecutiveFailures > 0 || h.zeroSince);
	return {
		failing: failing.map((h) => ({
			slug: h.companySlug,
			failures: h.consecutiveFailures,
			error: h.lastError,
			zeroSince: h.zeroSince,
			lastSuccess: h.lastSuccess,
		})),
		companies: health.length,
		log: log.map((l) => ({
			at: l.at,
			total: l.listingCount,
			new: l.newCount,
			changed: l.changedCount,
			removed: l.removedCount,
		})),
		users: users[0]?.n ?? 0,
		open: open[0]?.n ?? 0,
		waiting,
		resumes: resumes[0]?.n ?? 0,
		kits: kits[0]?.n ?? 0,
		kitStudents: kits[0]?.students ?? 0,
		wantPass: pass[0]?.n ?? 0,
	};
}

/** Who pressed "Tell me when it opens", newest first, and how each one can be reached. */
export async function passWaiting(db: Db) {
	const rows = await db
		.select({
			id: user.id,
			name: user.name,
			email: user.email,
			emailVerified: user.emailVerified,
			telegram: sql<number>`exists(select 1 from account where account.user_id = ${user.id} and account.provider_id = 'telegram')`,
			at: passInterest.createdAt,
		})
		.from(passInterest)
		.innerJoin(user, eq(user.id, passInterest.userId))
		.orderBy(desc(passInterest.createdAt))
		// shortcut: the newest 200; page it if more are ever waiting.
		.limit(200);
	return rows.map((r) => ({
		id: r.id,
		name: r.name,
		reach:
			[canEmail(r) ? r.email : null, r.telegram ? "Telegram" : null].filter(Boolean).join(", ") ||
			"No way to reach them",
		date: r.at.toISOString().slice(0, 10),
	}));
}

export async function searchListings(db: Db, q: string) {
	const term = `%${q.replace(/[%_]/g, "")}%`;
	return db
		.select({
			id: listings.id,
			company: listings.company,
			title: listings.title,
			hidden: listings.hidden,
			status: listings.status,
		})
		.from(listings)
		.where(q ? or(like(listings.title, term), like(listings.company, term)) : sql`1=1`)
		.orderBy(desc(listings.firstSeen))
		.limit(40);
}

export async function setHidden(db: Db, id: string, hidden: boolean) {
	await db.update(listings).set({ hidden }).where(eq(listings.id, id));
	await refreshSnapshot(db);
}
