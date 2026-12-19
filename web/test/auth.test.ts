import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAuth } from "~/.server/auth";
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
		({ DB: ctx.d1, BETTER_AUTH_SECRET: "x".repeat(40), TELEGRAM_LOGIN_BOT_TOKEN: BOT, TELEGRAM_LOGIN_BOT_USERNAME: "bot" }) as unknown as Env;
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
