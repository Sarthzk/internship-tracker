import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "~/.server/db";
import { applyIngest } from "~/.server/ingest";
import { givePass } from "~/.server/pass";
import { passFeatures } from "~/.server/plan";
import { addWatch, listWatches, removeWatch, sendTest } from "~/.server/watch";
import type { Listing } from "~/lib/listing";
import { makeD1 } from "./helpers/d1";

const L = (n: number): Listing => ({
	id: `x:c${n}:1`,
	company: `Company ${n}`,
	company_slug: `c${n}`,
	title: "Intern",
	category: "swe",
	cities: ["Pune"],
	is_remote: false,
	url: "https://example.com",
	first_seen: new Date().toISOString(),
	date_posted: null,
	batches: [],
	term: "unknown",
	start_year: null,
	duration_months: null,
	status: "open",
	closed_at: null,
});
const student = { id: "asha", role: "user" };

let ctx: Awaited<ReturnType<typeof makeD1>>;
let db: ReturnType<typeof getDb>;
beforeAll(async () => {
	ctx = await makeD1();
	db = getDb(ctx.d1);
	await applyIngest(db, { listings: Array.from({ length: 22 }, (_, i) => L(i + 1)), health: [] });
});
beforeEach(async () => {
	await ctx.d1.prepare("delete from user").run();
	await ctx.d1
		.prepare("insert into user (id,name,email,created_at,updated_at) values ('asha','a','a',0,0)")
		.run();
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => ctx.dispose());

describe("company watch", () => {
	it("needs a pass, and only takes companies we track", async () => {
		expect(await addWatch(db, student, "c1")).toBe(false);
		await givePass(db, "asha", 1);
		expect(await addWatch(db, student, "nobody")).toBe(false);
		expect(await addWatch(db, student, "c1")).toBe(true);
		expect(await addWatch(db, student, "c1")).toBe(true); // pressed twice
		expect(await listWatches(db, "asha")).toEqual([{ slug: "c1", company: "Company 1" }]);
		await removeWatch(db, "asha", "c1");
		expect(await listWatches(db, "asha")).toEqual([]);
	});

	it("stops at 20, even when two ask for the last place at once", async () => {
		await givePass(db, "asha", 1);
		for (let i = 1; i <= 19; i++) await addWatch(db, student, `c${i}`);
		const results = await Promise.all([addWatch(db, student, "c20"), addWatch(db, student, "c21")]);
		expect(results.filter(Boolean)).toHaveLength(1);
		expect(await listWatches(db, "asha")).toHaveLength(20);
	});

	it("goes with the account", async () => {
		await givePass(db, "asha", 1);
		await addWatch(db, student, "c1");
		await ctx.d1.prepare("delete from user").run();
		expect(await listWatches(db, "asha")).toEqual([]);
	});

	it("is shown to holders always, and to admins only once the switch is moved", async () => {
		const admin = { id: "asha", role: "admin" };
		expect(await passFeatures({}, db, admin)).toBe(false);
		expect(await passFeatures({ PASS_MODE: "admin" }, db, admin)).toBe(true);
		expect(await passFeatures({ PASS_MODE: "on" }, db, student)).toBe(false);
		await givePass(db, "asha", 1);
		expect(await passFeatures({}, db, student)).toBe(true);
	});
});

describe("test message", () => {
	it("says what to do when Telegram cannot reach the student", async () => {
		const send = vi.fn(async () => "ok" as const);
		expect(await sendTest(db, "asha", "t", send)).toBe("connect");
		expect(send).not.toHaveBeenCalled();
		await ctx.d1
			.prepare(
				"insert into account (id,account_id,provider_id,user_id,created_at,updated_at) values ('a','77','telegram','asha',0,0)",
			)
			.run();
		expect(await sendTest(db, "asha", "t", send)).toBe("sent");
		expect(send).toHaveBeenCalledWith("77", expect.stringContaining("test message"));
		expect(await sendTest(db, "asha", "t", async () => "blocked")).toBe("start");
		expect(await sendTest(db, "asha", "t", async () => "rejected")).toBe("start");
		expect(await sendTest(db, "asha", "t", async () => "failed")).toBe("later");
	});
});
