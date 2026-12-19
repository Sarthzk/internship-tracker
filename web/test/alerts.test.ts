import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DAILY_LIMIT, type Send, formatAlert, matches, sendAlerts, setAlerts, type Subscriber } from "~/.server/alerts";
import { getDb } from "~/.server/db";
import { saveProfile } from "~/.server/personal";
import type { Listing } from "~/lib/listing";
import { makeD1 } from "./helpers/d1";

const L = (n: number, over: Partial<Listing> = {}): Listing => ({
	id: `greenhouse:acme:${n}`, company: "Acme <Co>", company_slug: "acme", title: `Intern ${n}`, category: "swe", cities: ["Pune"],
	is_remote: false, url: `https://example.com/${n}`, first_seen: new Date().toISOString(), date_posted: null, batches: [], term: "unknown",
	start_year: null, duration_months: null, status: "open", closed_at: null, ...over,
});
const S = (over: Partial<Subscriber> = {}): Subscriber => ({ userId: "u", chatId: "1", gradYear: null, cities: [], categories: [], ...over });

describe("matches", () => {
	it("treats empty preferences as anything and never guesses a batch", () => {
		expect(matches(L(1), S())).toBe(true);
		expect(matches(L(1), S({ categories: ["quant"] }))).toBe(false);
		expect(matches(L(1), S({ cities: ["Bengaluru"] }))).toBe(false);
		expect(matches(L(1, { is_remote: true, cities: [] }), S({ cities: ["Remote"] }))).toBe(true);
		expect(matches(L(1), S({ gradYear: 2027 }))).toBe(true); // batch not stated: not held back
		expect(matches(L(1, { batches: [2028] }), S({ gradYear: 2027 }))).toBe(false);
		expect(matches(L(1, { batches: [2027, 2028] }), S({ gradYear: 2027 }))).toBe(true);
	});
	it("escapes HTML in the message", () => {
		expect(formatAlert(L(1))).toContain("Acme &lt;Co&gt;");
	});
});

describe("sendAlerts", () => {
	let ctx: Awaited<ReturnType<typeof makeD1>>;
	beforeAll(async () => {
		ctx = await makeD1();
		const t = Date.now();
		await ctx.d1.batch(["A", "B"].map((n) => ctx.d1.prepare(`insert into user (id,name,email,created_at,updated_at) values ('${n}','${n}','${n}@x.test',?,?)`).bind(t, t)));
		// A has Telegram linked (chat id 111); B signed in another way
		await ctx.d1.prepare("insert into account (id,account_id,provider_id,user_id,created_at,updated_at) values ('a1','111','telegram','A',?,?)").bind(t, t).run();
		await ctx.d1.prepare("insert into account (id,account_id,provider_id,user_id,created_at,updated_at) values ('b1','g','google','B',?,?)").bind(t, t).run();
		const db = getDb(ctx.d1);
		for (const u of ["A", "B"]) await saveProfile(db, u, { gradYear: null, college: null, degree: null, cities: ["Pune"], categories: [] });
		await setAlerts(db, "A", true);
		await setAlerts(db, "B", true);
	});
	afterAll(() => ctx.dispose());

	it("sends once per listing to Telegram users only, then not again", async () => {
		const db = getDb(ctx.d1);
		const sent: [string, string][] = [];
		const send: Send = async (c, h) => (sent.push([c, h]), "ok");
		const r1 = await sendAlerts(db, [L(1)], send);
		expect(r1.sent).toBe(1);
		expect(sent.map((s) => s[0])).toEqual(["111"]);
		const r2 = await sendAlerts(db, [L(1)], send);
		expect(r2.sent).toBe(0);
		expect(sent).toHaveLength(1);
	});

	it("caps at the daily limit", async () => {
		const db = getDb(ctx.d1);
		let n = 0;
		const send: Send = async () => (n++, "ok");
		const many = Array.from({ length: 40 }, (_, i) => L(100 + i));
		await sendAlerts(db, many, send);
		expect(n).toBe(DAILY_LIMIT - 1); // one already went out in the first test
	});

	it("does not record failed sends, and switches alerts off when the user blocked the bot", async () => {
		const db = getDb(ctx.d1);
		await ctx.d1.prepare("delete from notification").run();
		const r = await sendAlerts(db, [L(500)], async () => "failed");
		expect(r).toMatchObject({ sent: 0, skipped: 1 });
		expect((await ctx.d1.prepare("select count(*) n from notification").first<{ n: number }>())?.n).toBe(0);
		const b = await sendAlerts(db, [L(501)], async () => "blocked");
		expect(b.disabled).toBe(1);
		expect((await ctx.d1.prepare("select alerts_on from profile where user_id='A'").first<{ alerts_on: number }>())?.alerts_on).toBe(0);
	});
});
