import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getAuth } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { kitsLeft } from "~/.server/kit";
import { verifyTelegram } from "~/.server/telegram-login";
import { safeNext } from "~/lib/safe-next";
import { makeD1 } from "./helpers/d1";

const BOT = "123456:TEST-bot-token";
const enc = new TextEncoder();

async function signed(fields: Record<string, string | number>, token = BOT) {
	const check = Object.keys(fields)
		.sort()
		.map((k) => `${k}=${fields[k]}`)
		.join("\n");
	const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(token)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const mac = await crypto.subtle.sign("HMAC", key, enc.encode(check));
	return { ...fields, hash: [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("") };
}

const NOW = 1_800_000_000;
const base = { id: 42, first_name: "Asha", username: "asha", auth_date: NOW };

describe("verifyTelegram", () => {
	it("accepts a correctly signed payload", async () => {
		expect(await verifyTelegram(await signed(base), BOT, NOW + 60)).toBe(true);
	});
	it("rejects a tampered field", async () => {
		const p = await signed(base);
		expect(await verifyTelegram({ ...p, id: 43 }, BOT, NOW)).toBe(false);
	});
	it("rejects another bot's signature and an empty token", async () => {
		expect(await verifyTelegram(await signed(base, "999:other"), BOT, NOW)).toBe(false);
		expect(await verifyTelegram(await signed(base), "", NOW)).toBe(false);
	});
	it("rejects data older than 24 hours", async () => {
		expect(await verifyTelegram(await signed(base), BOT, NOW + 24 * 3600 + 1)).toBe(false);
	});
	it("rejects a malformed hash", async () => {
		expect(await verifyTelegram({ ...base, hash: "zz" }, BOT, NOW)).toBe(false);
	});
});

describe("safeNext", () => {
	it("allows only local paths", () => {
		expect(safeNext("/account?x=1")).toBe("/account?x=1");
		for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)", "/a\nb", "", null]) {
			expect(safeNext(bad as string | null)).toBe("/");
		}
	});
});

describe("Telegram sign-in endpoint", () => {
	let ctx: Awaited<ReturnType<typeof makeD1>>;
	beforeAll(async () => {
		ctx = await makeD1();
	});
	afterAll(() => ctx.dispose());
	const env = () =>
		({ DB: ctx.d1, BETTER_AUTH_SECRET: "x".repeat(40), TELEGRAM_LOGIN_BOT_TOKEN: BOT }) as unknown as Env;
	const post = async (body: unknown) =>
		getAuth(env(), "http://localhost:5173").handler(
			new Request("http://localhost:5173/api/auth/sign-in/telegram", {
				method: "POST",
				headers: { "content-type": "application/json", origin: "http://localhost:5173" },
				body: JSON.stringify(body),
			}),
		);

	it("rejects a forged payload without creating a user", async () => {
		const res = await post({ ...base, auth_date: Math.floor(Date.now() / 1000), hash: "0".repeat(64) });
		expect(res.status).toBe(401);
		expect((await ctx.d1.prepare("select count(*) n from user").first<{ n: number }>())?.n).toBe(0);
	});

	it("signs in once, then reuses the same user", async () => {
		const p = await signed({ ...base, auth_date: Math.floor(Date.now() / 1000) });
		const first = await post(p);
		expect(first.status).toBe(200);
		expect(first.headers.get("set-cookie")).toContain("session_token");
		await post(p);
		expect((await ctx.d1.prepare("select count(*) n from user").first<{ n: number }>())?.n).toBe(1);
		const u = await ctx.d1.prepare("select email, email_verified, role from user").first<{ email: string; email_verified: number; role: string }>();
		expect(u).toEqual({ email: "tg-42@users.telegram.invalid", email_verified: 0, role: "user" });
	});
});

describe("account deletion", () => {
	it("leaves no rows behind", async () => {
		const ctx = await makeD1();
		const t = Date.now();
		await ctx.d1.batch([
			ctx.d1.prepare("insert into user (id,name,email,created_at,updated_at) values ('u1','A','a@x.test',?,?)").bind(t, t),
			ctx.d1.prepare("insert into account (id,account_id,provider_id,user_id,created_at,updated_at) values ('a1','g1','google','u1',?,?)").bind(t, t),
			ctx.d1.prepare("insert into session (id,expires_at,token,created_at,updated_at,user_id) values ('s1',?,'tok',?,?,'u1')").bind(t + 1000, t, t),
		]);
		await ctx.d1.prepare("delete from user where id='u1'").run();
		for (const table of ["user", "account", "session"]) {
			expect((await ctx.d1.prepare(`select count(*) n from ${table}`).first<{ n: number }>())?.n).toBe(0);
		}
		await ctx.dispose();
	});
});

describe("connecting a second way to sign in", () => {
	const ORIGIN = "http://localhost:5173";
	let requests = 0; // a new address each time, or the sign-in rate limit (3 in 10 s) kicks in
	let ctx: Awaited<ReturnType<typeof makeD1>>;
	beforeAll(async () => {
		ctx = await makeD1();
	});
	afterAll(() => ctx.dispose());
	afterEach(() => vi.unstubAllGlobals());

	const call = (path: string, cookie = "", body?: unknown) =>
		getAuth(
			{ DB: ctx.d1, BETTER_AUTH_SECRET: "x".repeat(40), TELEGRAM_LOGIN_BOT_TOKEN: BOT, GOOGLE_CLIENT_ID: "gid", GOOGLE_CLIENT_SECRET: "gs" } as unknown as Env,
			ORIGIN,
		).handler(
			new Request(`${ORIGIN}/api/auth${path}`, {
				method: body ? "POST" : "GET",
				headers: { origin: ORIGIN, cookie, "cf-connecting-ip": `10.0.0.${++requests}`, ...(body ? { "content-type": "application/json" } : {}) },
				body: body ? JSON.stringify(body) : undefined,
			}),
		);
	const cookies = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("=")).join("; ");
	const telegram = (id: number) => signed({ ...base, id, auth_date: Math.floor(Date.now() / 1000) });
	const accounts = async () =>
		(await ctx.d1.prepare("select provider_id || ':' || account_id k, user_id u from account order by k").all<{ k: string; u: string }>()).results;

	/** Goes through Google's redirect with Google's token endpoint faked. */
	async function google(path: "/link-social" | "/sign-in/social", sub: string, cookie = "") {
		const start = await call(path, cookie, { provider: "google", callbackURL: "/account", errorCallbackURL: "/account" });
		const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state");
		const part = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
		const now = Math.floor(Date.now() / 1000);
		const idToken = `${part({ alg: "none" })}.${part({ sub, email: `${sub}@gmail.test`, email_verified: true, name: "Asha G", aud: "gid", iss: "https://accounts.google.com", iat: now, exp: now + 600 })}.x`;
		vi.stubGlobal("fetch", async () => Response.json({ access_token: "a", id_token: idToken, token_type: "Bearer", expires_in: 3600 }));
		return call(`/callback/google?code=c&state=${state}`, `${cookie}; ${cookies(start)}`);
	}

	it("adds Google to a Telegram account, and Google then opens that same account", async () => {
		const cookie = cookies(await call("/sign-in/telegram", "", await telegram(1)));
		const linked = await google("/link-social", "g1", cookie);
		expect(linked.headers.get("location")).toBe("/account");
		await google("/sign-in/social", "g1");
		const rows = await accounts();
		expect(rows.map((r) => r.k)).toEqual(["google:g1", "telegram:1"]);
		expect(new Set(rows.map((r) => r.u)).size).toBe(1);
		expect((await ctx.d1.prepare("select count(*) n from user").first<{ n: number }>())?.n).toBe(1);
	});

	it("adds Telegram to a Google account, once", async () => {
		const cookie = cookies(await google("/sign-in/social", "g2"));
		expect((await call("/link/telegram", cookie, await telegram(2))).status).toBe(200);
		expect((await call("/link/telegram", cookie, await telegram(2))).status).toBe(200);
		expect((await call("/link/telegram", cookie, await telegram(3))).status).toBe(409); // one Telegram per account
		const rows = (await accounts()).filter((r) => /g2|:2|:3/.test(r.k));
		expect(rows.map((r) => r.k)).toEqual(["google:g2", "telegram:2"]);
		expect(rows[0].u).toBe(rows[1].u);
	});

	it("never takes a sign-in away from another account, and needs a session and a real signature", async () => {
		const before = await accounts();
		const cookie = cookies(await google("/sign-in/social", "g3"));
		expect((await call("/link/telegram", cookie, await telegram(1))).status).toBe(409);
		expect((await call("/link/telegram", cookie, { ...(await telegram(9)), id: 10 })).status).toBe(401);
		expect((await call("/link/telegram", "", await telegram(9))).status).toBe(401);
		const taken = await google("/link-social", "g1", cookie);
		expect(taken.headers.get("location")).toContain("error=account_already_linked_to_different_user");
		expect((await accounts()).filter((r) => r.k !== "google:g3")).toEqual(before);
	});

	it("does not hand out the free kits again after the account is deleted", async () => {
		const signIn = async () => cookies(await call("/sign-in/telegram", "", await telegram(77)));
		const who = () =>
			ctx.d1
				.prepare("select user_id id, free_kits_before before from account join user on user.id = user_id where account_id = '77'")
				.first<{ id: string; before: number }>();

		const cookie = await signIn();
		const first = await who();
		await ctx.d1.batch(
			["l1", "l2"].map((l) =>
				ctx.d1.prepare("insert into kit (user_id,listing_id,company,title,url,created_at) values (?,?,'c','t','u',0)").bind(first?.id, l),
			),
		);
		expect((await call("/delete-user", cookie, {})).status).toBe(200);
		expect(await who()).toBeNull();

		const again = await signIn();
		const second = await who();
		expect(second?.id).not.toBe(first?.id);
		expect(second?.before).toBe(2);
		expect(await kitsLeft(getDb(ctx.d1), { id: second?.id ?? "", role: "user" })).toBe(0);
		// Deleting a second time must not wipe the record.
		await call("/delete-user", again, {});
		await signIn();
		expect((await who())?.before).toBe(2);
	});
});
