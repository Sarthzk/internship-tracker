import { eq } from "drizzle-orm";
import { alertsOn } from "~/.server/alerts";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { emailOn } from "~/.server/digest";
import { getPass } from "~/.server/pass";
import { getProfile, listApplications, listBookmarks } from "~/.server/personal";
import { account, kit, passInterest, resume, session, sheet } from "~/.server/schema";
import { listWatches } from "~/.server/watch";
import type { Route } from "./+types/account.export";

/** Everything we hold about the signed-in user (DPDP access right). Tokens and secrets are left out.
 *  Later phases add their own tables (profile, bookmarks, applications) here. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const user = await getUser(request, context.cloudflare.env);
	if (!user) return new Response("Sign in first", { status: 401 });
	const db = getDb(context.cloudflare.env.DB);
	const [accounts, sessions, profile, bookmarks, applications] = await Promise.all([
		db
			.select({ provider: account.providerId, linkedAt: account.createdAt })
			.from(account)
			.where(eq(account.userId, user.id)),
		db
			.select({
				createdAt: session.createdAt,
				expiresAt: session.expiresAt,
				userAgent: session.userAgent,
			})
			.from(session)
			.where(eq(session.userId, user.id)),
		getProfile(db, user.id),
		listBookmarks(db, user.id),
		listApplications(db, user.id),
	]);
	return new Response(
		JSON.stringify(
			{
				exportedAt: new Date().toISOString(),
				user,
				profile,
				resume: (await db.select().from(resume).where(eq(resume.userId, user.id)))[0] ?? null,
				applicationKits: await db.select().from(kit).where(eq(kit.userId, user.id)),
				interviewSheets: await db.select().from(sheet).where(eq(sheet.userId, user.id)),
				askedForPass:
					(await db.select().from(passInterest).where(eq(passInterest.userId, user.id)))[0]
						?.createdAt ?? null,
				pass: await getPass(db, user.id),
				watchedCompanies: await listWatches(db, user.id),
				settings: {
					telegramAlerts: await alertsOn(db, user.id),
					dailyEmail: await emailOn(db, user.id),
				},
				bookmarks,
				applications,
				accounts,
				sessions,
			},
			null,
			2,
		),
		{
			headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
		},
	);
}
