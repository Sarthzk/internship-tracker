import { eq } from "drizzle-orm";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { account, session } from "~/.server/schema";
import type { Route } from "./+types/account.export";

/** Everything we hold about the signed-in user (DPDP access right). Tokens and secrets are left out.
 *  Later phases add their own tables (profile, bookmarks, applications) here. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const user = await getUser(request, context.cloudflare.env);
	if (!user) return new Response("Sign in first", { status: 401 });
	const db = getDb(context.cloudflare.env.DB);
	const [accounts, sessions] = await Promise.all([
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
	]);
	return new Response(
		JSON.stringify({ exportedAt: new Date().toISOString(), user, accounts, sessions }, null, 2),
		{
			headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
		},
	);
}
