import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getDb } from "./db";
import { rememberFreeKits, restoreFreeKits } from "./free-kits";
import * as schema from "./schema";
import { telegramLogin } from "./telegram-login";

/** Which sign-in methods have credentials configured (so a half-configured site still works). */
export function providers(env: Env) {
	return {
		google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
		github: Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
		telegram: Boolean(env.TELEGRAM_LOGIN_BOT_TOKEN),
	};
}

/** The part of a bot token before ":" is the bot's public id; the rest is the secret and stays here. */
export const telegramBotId = (env: Env) => env.TELEGRAM_LOGIN_BOT_TOKEN?.split(":")[0] ?? "";

/** One auth instance per request: the D1 binding only exists inside a request. */
export function getAuth(env: Env, baseURL: string) {
	const on = providers(env);
	return betterAuth({
		baseURL,
		secret: env.BETTER_AUTH_SECRET,
		database: drizzleAdapter(getDb(env.DB), {
			provider: "sqlite",
			schema: {
				user: schema.user,
				session: schema.session,
				account: schema.account,
				verification: schema.verification,
			},
		}),
		socialProviders: {
			...(on.google
				? {
						google: {
							clientId: env.GOOGLE_CLIENT_ID as string,
							clientSecret: env.GOOGLE_CLIENT_SECRET as string,
						},
					}
				: {}),
			...(on.github
				? {
						github: {
							clientId: env.GITHUB_CLIENT_ID as string,
							clientSecret: env.GITHUB_CLIENT_SECRET as string,
						},
					}
				: {}),
		},
		plugins: on.telegram ? [telegramLogin(env.TELEGRAM_LOGIN_BOT_TOKEN as string)] : [],
		user: {
			additionalFields: { role: { type: "string", defaultValue: "user", input: false } },
			deleteUser: {
				enabled: true,
				beforeDelete: (u) => rememberFreeKits(getDb(env.DB), env.BETTER_AUTH_SECRET, u.id),
			},
		},
		databaseHooks: {
			account: {
				create: {
					after: (a) => restoreFreeKits(getDb(env.DB), env.BETTER_AUTH_SECRET, a.userId),
				},
			},
		},
		account: {
			accountLinking: {
				enabled: true,
				trustedProviders: ["google", "github"],
				// Only for "Connect" while signed in: a Telegram account has no real email to match.
				allowDifferentEmails: true,
			},
		},
		session: {
			expiresIn: 60 * 60 * 24 * 30,
			updateAge: 60 * 60 * 24,
			cookieCache: { enabled: true, maxAge: 5 * 60 },
		},
		rateLimit: { enabled: true, window: 60, max: 30 },
		advanced: {
			useSecureCookies: baseURL.startsWith("https://"),
			// Set by Cloudflare. The default (x-forwarded-for) can be forged to dodge the rate limit.
			ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
		},
	});
}

export type AppUser = {
	id: string;
	name: string;
	email: string;
	emailVerified: boolean;
	image: string | null;
	role: string;
};

/** The signed-in user, or null. Never throws: a broken auth setup must not take the site down. */
export async function getUser(request: Request, env: Env): Promise<AppUser | null> {
	if (!request.headers.get("cookie")) return null;
	try {
		const session = await getAuth(env, new URL(request.url).origin).api.getSession({
			headers: request.headers,
		});
		if (!session) return null;
		const u = session.user as typeof session.user & { role?: string };
		return {
			id: u.id,
			name: u.name,
			email: u.email,
			emailVerified: u.emailVerified,
			image: u.image ?? null,
			role: u.role ?? "user",
		};
	} catch {
		return null;
	}
}
