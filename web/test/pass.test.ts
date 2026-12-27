import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getAuth } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { getKit, type Kit, kitsLeft, makeKit, saveResume } from "~/.server/kit";
import { endPass, getPass, givePass, passAccounts } from "~/.server/pass";
import { hasPass, passMode } from "~/.server/plan";
import { loader as exportData } from "~/routes/account.export";
import { action as adminAction, loader as adminLoader } from "~/routes/admin";
import { loader as me, action as meAction } from "~/routes/api.me";
import { makeD1 } from "./helpers/d1";

const HOUR = 3600_000;
const ORIGIN = "http://localhost:5173";
const BOT = "123456:TEST-bot-token";
const RESUME = `Asha Rao, B.Tech Computer Science, 2027\n${"Built a results portal in Python. ".repeat(8)}`;
const JOB = "We need interns who know Python. ".repeat(5);
const ANSWER: Kit = {
	fit: [{ need: "Python", evidence: null }],
	rewrites: [],
	why_company: "I like building internal tools.",
	why_you: "",
	referral: "",
};

let ctx: Awaited<ReturnType<typeof makeD1>>;
let db: ReturnType<typeof getDb>;
const student = { id: "asha", role: "user" };
const env = () =>
	({
		DB: ctx.d1,
		BETTER_AUTH_SECRET: "x".repeat(40),
		BETTER_AUTH_URL: ORIGIN,
		TELEGRAM_LOGIN_BOT_TOKEN: BOT,
	}) as unknown as Env;
const ok = async () =>
	new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(ANSWER) } }] }));
const make = (n: number, post: typeof fetch = ok, user = student) =>
	makeKit(
		db,
		{ GROQ_API_KEY: "k" },
		user,
		{ id: `x:acme:${n}`, company: "Acme", title: `Intern ${n}`, url: "https://example.com" },
		{ job: JOB, agreed: ["groq"] },
		post,
	);
const addUser = (id: string) =>
	ctx.d1
		.prepare("insert into user (id,name,email,created_at,updated_at) values (?1,?1,?1,0,0)")
		.bind(id)
		.run();
/** Kit rows as if made `ago` milliseconds ago. */
const seed = async (n: number, onPass: boolean, ago = HOUR) => {
	for (let i = 0; i < n; i++)
		await ctx.d1
			.prepare(
				"insert into kit (user_id,listing_id,company,title,url,result,on_pass,created_at) values ('asha',?1,'a','t','u','{}',?2,?3)",
			)
			.bind(`seed:${onPass}:${ago}:${i}`, onPass ? 1 : 0, Date.now() - ago)
			.run();
};
const args = (path: string, cookie = "", form?: Record<string, string>) =>
	({
		request: new Request(`${ORIGIN}${path}`, {
			method: form ? "POST" : "GET",
			headers: { cookie },
			body: form ? new URLSearchParams(form) : undefined,
		}),
		context: { cloudflare: { env: env() } },
		params: {},
	}) as never;

beforeAll(async () => {
	ctx = await makeD1();
	db = getDb(ctx.d1);
});
beforeEach(async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	await ctx.d1.prepare("delete from user").run();
	await addUser("asha");
	await saveResume(db, "asha", RESUME);
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => ctx.dispose());

describe("the launch switch", () => {
	it("is off unless set to admin or on", () => {
		for (const [value, mode] of [
			[undefined, "off"],
			["", "off"],
			["yes", "off"],
			["admin", "admin"],
			["on", "on"],
		] as const)
			expect(passMode({ PASS_MODE: value })).toBe(mode);
	});
});

describe("who has a pass", () => {
	it("is off without one, on while it runs, off once it expires or is ended", async () => {
		expect(await hasPass(db, student)).toBe(false);
		await givePass(db, "asha", 30);
		expect(await hasPass(db, student)).toBe(true);
		expect(await hasPass(db, student, Date.now() + 31 * 24 * HOUR)).toBe(false);
		await endPass(db, "asha");
		expect(await hasPass(db, student)).toBe(false);
	});

	it("counts an admin as a holder", async () => {
		expect(await hasPass(db, { id: "asha", role: "admin" })).toBe(true);
	});

	it("never lets a gift overwrite or end a paid pass that is running", async () => {
		const endsAt = Date.now() + 5 * HOUR;
		await ctx.d1
			.prepare("insert into pass values ('asha',?1,'razorpay',1,0,0)")
			.bind(endsAt)
			.run();
		await givePass(db, "asha", 300);
		await endPass(db, "asha");
		expect(await getPass(db, "asha")).toMatchObject({ source: "razorpay", founder: true });
		expect((await getPass(db, "asha"))?.endsAt.getTime()).toBe(endsAt);
	});

	it("lists holders, or whoever the search matches", async () => {
		await addUser("ravi");
		await givePass(db, "asha", 7);
		expect((await passAccounts(db, "")).map((u) => u.id)).toEqual(["asha"]);
		expect((await passAccounts(db, "rav")).map((u) => [u.id, u.endsAt])).toEqual([["ravi", null]]);
	});
});

describe("kits with a pass", () => {
	it("gives ten a day and leaves the two free ones alone", async () => {
		await seed(1, false, 48 * HOUR); // a free kit made before the pass
		await givePass(db, "asha", 30);
		expect(await kitsLeft(db, student)).toBe(10);
		await seed(9, true);
		await seed(5, true, 25 * HOUR); // outside the 24 hours
		expect(await make(1)).toBeNull();
		expect(await make(2)).toBe("limit");
		await endPass(db, "asha");
		expect(await kitsLeft(db, student)).toBe(1); // only the free kit ever counted
		expect(await make(3)).toBeNull();
		expect(await make(4)).toBe("limit");
		// What was made with the pass can still be read.
		expect(await getKit(db, "asha", "x:acme:1")).not.toBeNull();
	});

	it("never gives two requests the last place", async () => {
		await givePass(db, "asha", 30);
		await seed(9, true);
		const results = await Promise.all([make(1), make(2)]);
		expect(results.filter((r) => r === null)).toHaveLength(1);
		expect(results).toContain("limit");
	});

	it("gives an admin the pass limit without a pass row", async () => {
		const admin = { id: "asha", role: "admin" };
		expect(await kitsLeft(db, admin)).toBe(10);
		expect(await make(1, ok, admin)).toBeNull();
		expect(await kitsLeft(db, admin)).toBe(9);
	});
});

describe("pages", () => {
	let requests = 0;
	const hex = (b: ArrayBuffer) =>
		[...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
	/** A real session through the Telegram sign-in, with a locally signed payload. */
	async function signIn(role: "user" | "admin") {
		const enc = new TextEncoder();
		const fields = { id: 7, first_name: "Meera", auth_date: Math.floor(Date.now() / 1000) };
		const check = Object.entries(fields)
			.map(([k, v]) => `${k}=${v}`)
			.sort()
			.join("\n");
		const key = await crypto.subtle.importKey(
			"raw",
			await crypto.subtle.digest("SHA-256", enc.encode(BOT)),
			{ name: "HMAC", hash: "SHA-256" },
			false,
			["sign"],
		);
		const hash = hex(await crypto.subtle.sign("HMAC", key, enc.encode(check)));
		const post = () =>
			getAuth(env(), ORIGIN).handler(
				new Request(`${ORIGIN}/api/auth/sign-in/telegram`, {
					method: "POST",
					headers: {
						"content-type": "application/json",
						origin: ORIGIN,
						// A new address each time, or the sign-in rate limit kicks in.
						"cf-connecting-ip": `10.0.0.${++requests}`,
					},
					body: JSON.stringify({ ...fields, hash }),
				}),
			);
		await post();
		const u = await ctx.d1.prepare("select id from user where id != 'asha'").first<{ id: string }>();
		await ctx.d1.prepare("update user set role = ?1 where id = ?2").bind(role, u?.id).run();
		// The session cookie remembers the role, so sign in again after setting it.
		const cookie = (await post()).headers
			.getSetCookie()
			.map((c) => c.split(";")[0])
			.join("; ");
		return { cookie, id: u?.id as string };
	}

	it("answers 404 to anyone but an admin", async () => {
		const { cookie } = await signIn("user");
		const give = { intent: "pass-give", userId: "asha", days: "30" };
		for (const who of ["", cookie]) {
			await expect(adminAction(args("/admin", who, give))).rejects.toMatchObject({
				init: { status: 404 },
			});
			await expect(adminLoader(args("/admin", who))).rejects.toMatchObject({
				init: { status: 404 },
			});
		}
		expect(await getPass(db, "asha")).toBeNull();
	});

	it("gives no end date to an admin whose own pass is over", async () => {
		const { cookie, id } = await signIn("admin");
		await givePass(db, id, 1);
		await endPass(db, id);
		expect((await me(args("/api/me", cookie))).pass).toEqual({ endsAt: null });
	});

	it("lets an admin give and end a pass", async () => {
		const { cookie } = await signIn("admin");
		await adminAction(args("/admin", cookie, { intent: "pass-give", userId: "asha", days: "30" }));
		expect(await hasPass(db, student)).toBe(true);
		expect((await adminLoader(args("/admin", cookie))).accounts.map((u) => u.id)).toEqual(["asha"]);
		await adminAction(args("/admin", cookie, { intent: "pass-end", userId: "asha" }));
		expect(await hasPass(db, student)).toBe(false);
		const bad = { intent: "pass-give", userId: "asha", days: "9999" };
		expect(await adminAction(args("/admin", cookie, bad))).toMatchObject({ status: 400 });
	});

	it("keeps watching and test messages to pass holders", async () => {
		const { cookie, id } = await signIn("user");
		for (const form of [{ intent: "watch", slug: "acme", on: "1" }, { intent: "test" }])
			expect(await meAction(args("/api/me", cookie, form))).toMatchObject({ status: 404 });
		expect((await me(args("/api/me", cookie))).watch).toBeNull();
		await givePass(db, id, 1);
		expect((await me(args("/api/me", cookie))).watch).toEqual([]);
	});

	it("tells the student about their pass, exports it and deletes it with the account", async () => {
		const { cookie, id } = await signIn("user");
		expect((await me(args("/api/me"))).pass).toBeNull();
		expect((await me(args("/api/me", cookie))).pass).toBeNull();
		await givePass(db, id, 30);
		const endsAt = (await getPass(db, id))?.endsAt.getTime();
		expect((await me(args("/api/me", cookie))).pass).toEqual({ endsAt });
		const file = (await (await exportData(args("/account/export", cookie))).json()) as {
			pass: { source: string };
		};
		expect(file.pass.source).toBe("gift");
		await ctx.d1.prepare("delete from user where id = ?1").bind(id).run();
		expect(await getPass(db, id)).toBeNull();
	});
});
