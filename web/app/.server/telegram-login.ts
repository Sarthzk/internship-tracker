import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint, sensitiveSessionMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";

const MAX_AGE_SECONDS = 24 * 60 * 60;
const enc = new TextEncoder();

export const telegramPayload = z
	.object({
		id: z.coerce.number().int().positive(),
		first_name: z.string().max(200),
		last_name: z.string().max(200).optional(),
		username: z.string().max(100).optional(),
		photo_url: z.string().url().startsWith("https://").max(500).optional(),
		auth_date: z.coerce.number().int(),
		hash: z.string().regex(/^[0-9a-f]{64}$/i),
	})
	.loose(); // keep fields Telegram may add: they are part of the signed text
export type TelegramPayload = z.infer<typeof telegramPayload>;

const hex = (bytes: ArrayBuffer) =>
	[...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Telegram Login Widget check: HMAC-SHA256 of the sorted `key=value` lines, keyed with
 *  SHA-256(bot token). Compared in constant time; data older than 24 h is rejected. */
export async function verifyTelegram(
	payload: Record<string, unknown>,
	botToken: string,
	nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
	if (!botToken) return false;
	const parsed = telegramPayload.safeParse(payload);
	if (!parsed.success) return false;
	if (Math.abs(nowSeconds - parsed.data.auth_date) > MAX_AGE_SECONDS) return false;
	const { hash, ...rest } = payload as Record<string, unknown> & { hash: string };
	const checkString = Object.keys(rest)
		.sort()
		.map((k) => `${k}=${rest[k]}`)
		.join("\n");
	const secret = await crypto.subtle.digest("SHA-256", enc.encode(botToken));
	const key = await crypto.subtle.importKey(
		"raw",
		secret,
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign", "verify"],
	);
	const expected = hex(await crypto.subtle.sign("HMAC", key, enc.encode(checkString)));
	const a = enc.encode(expected);
	const b = enc.encode(hash.toLowerCase());
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
	return diff === 0;
}

/** "Sign in with Telegram": the widget posts its signed data here; we create or find the user
 *  and start a normal Better Auth session. Telegram gives no email, so the user gets a
 *  non-routable placeholder one (never verified) until they link Google or GitHub. */
export const telegramLogin = (botToken: string): BetterAuthPlugin => ({
	id: "telegram-login",
	endpoints: {
		signInTelegram: createAuthEndpoint(
			"/sign-in/telegram",
			{ method: "POST", body: telegramPayload },
			async (ctx) => {
				if (!(await verifyTelegram(ctx.body, botToken))) {
					throw ctx.error("UNAUTHORIZED", { message: "Telegram sign-in could not be verified" });
				}
				const tgId = String(ctx.body.id);
				const existing = await ctx.context.adapter.findOne<{ userId: string }>({
					model: "account",
					where: [
						{ field: "providerId", value: "telegram" },
						{ field: "accountId", value: tgId },
					],
				});
				let userId = existing?.userId;
				if (!userId) {
					const name = [ctx.body.first_name, ctx.body.last_name].filter(Boolean).join(" ");
					const created = await ctx.context.internalAdapter.createUser(
						{
							name,
							email: `tg-${tgId}@users.telegram.invalid`,
							emailVerified: false,
							image: ctx.body.photo_url,
						},
						{ method: "telegram" },
					);
					await ctx.context.internalAdapter.linkAccount({
						userId: created.id,
						providerId: "telegram",
						accountId: tgId,
					});
					userId = created.id;
				}
				const user = await ctx.context.internalAdapter.findUserById(userId);
				if (!user) throw ctx.error("INTERNAL_SERVER_ERROR", { message: "user missing" });
				const session = await ctx.context.internalAdapter.createSession(user.id);
				await setSessionCookie(ctx, { session, user });
				return ctx.json({ ok: true });
			},
		),
		/** Adds Telegram to the signed-in account. Never moves it from another account: 409 instead. */
		linkTelegram: createAuthEndpoint(
			"/link/telegram",
			{ method: "POST", body: telegramPayload, use: [sensitiveSessionMiddleware] },
			async (ctx) => {
				if (!(await verifyTelegram(ctx.body, botToken))) {
					throw ctx.error("UNAUTHORIZED", { message: "Telegram sign-in could not be verified" });
				}
				const accountId = String(ctx.body.id);
				const userId = ctx.context.session.user.id;
				const owner = await ctx.context.adapter.findOne<{ userId: string }>({
					model: "account",
					where: [
						{ field: "providerId", value: "telegram" },
						{ field: "accountId", value: accountId },
					],
				});
				if (owner?.userId === userId) return ctx.json({ ok: true });
				const mine = await ctx.context.internalAdapter.findAccounts(userId);
				if (owner || mine.some((a) => a.providerId === "telegram")) {
					throw ctx.error("CONFLICT", { message: "Telegram is already connected elsewhere" });
				}
				await ctx.context.internalAdapter.linkAccount({
					userId,
					providerId: "telegram",
					accountId,
				});
				return ctx.json({ ok: true });
			},
		),
	},
});
