import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminOverview, passWaiting } from "~/.server/admin";
import { getDb } from "~/.server/db";
import { applyIngest } from "~/.server/ingest";
import { askForPass, wantsPass } from "~/.server/pass";
import {
	getProfile,
	listApplications,
	listBookmarks,
	removeApplication,
	saveProfile,
	toggleBookmark,
	trackListing,
	updateApplication,
} from "~/.server/personal";
import type { Listing } from "~/lib/listing";
import { makeD1 } from "./helpers/d1";

const L = (n: number): Listing => ({
	id: `greenhouse:acme:${n}`, company: "Acme", company_slug: "acme", title: `Intern ${n}`, category: "swe", cities: ["Pune"],
	is_remote: false, url: `https://example.com/${n}`, first_seen: new Date().toISOString(), date_posted: null, batches: [], term: "unknown",
	start_year: null, duration_months: null, status: "open", closed_at: null,
});

let ctx: Awaited<ReturnType<typeof makeD1>>;
let db: ReturnType<typeof getDb>;
beforeAll(async () => {
	ctx = await makeD1();
	db = getDb(ctx.d1);
	const t = Date.now();
	await ctx.d1.batch(["A", "B"].map((n) => ctx.d1.prepare(`insert into user (id,name,email,created_at,updated_at) values ('${n}','${n}','${n}@x.test',?,?)`).bind(t, t)));
	await applyIngest(db, { listings: [L(1), L(2)], health: [] });
});
afterAll(() => ctx.dispose());

describe("personal data", () => {
	it("counts a student who asks for the pass twice once, and only that student", async () => {
		await askForPass(db, "A");
		await askForPass(db, "A");
		expect((await adminOverview(db)).wantPass).toBe(1);
		// Unverified address and no Telegram: listed, but not as reachable.
		expect(await passWaiting(db)).toMatchObject([{ name: "A", reach: "No way to reach them" }]);
		await ctx.d1
			.prepare("insert into account (id,account_id,provider_id,user_id,created_at,updated_at) values ('t','1','telegram','A',0,0)")
			.run();
		await ctx.d1.prepare("update user set email_verified = 1 where id = 'A'").run();
		expect((await passWaiting(db))[0]?.reach).toBe("A@x.test, Telegram");
		expect([await wantsPass(db, "A"), await wantsPass(db, "B")]).toEqual([true, false]);
	});

	it("toggles bookmarks per user and ignores unknown listings", async () => {
		expect(await toggleBookmark(db, "A", L(1).id)).toBe(true);
		expect(await toggleBookmark(db, "A", "nope")).toBe(false);
		expect((await listBookmarks(db, "A")).map((b) => b.title)).toEqual(["Intern 1"]);
		expect(await listBookmarks(db, "B")).toEqual([]);
		expect(await toggleBookmark(db, "A", L(1).id)).toBe(false);
		expect(await listBookmarks(db, "A")).toEqual([]);
	});

	it("keeps applications private: user B cannot read, change or delete A's", async () => {
		await trackListing(db, "A", L(2).id);
		await trackListing(db, "A", L(2).id); // idempotent
		const [app] = await listApplications(db, "A");
		expect(await listApplications(db, "A")).toHaveLength(1);
		expect(await listApplications(db, "B")).toEqual([]);
		expect(await updateApplication(db, "B", app.id, { status: "offer" })).toBe(false);
		await removeApplication(db, "B", app.id);
		expect(await listApplications(db, "A")).toHaveLength(1);
		expect(await updateApplication(db, "A", app.id, { status: "applied", notes: "referred" })).toBe(true);
		const [after] = await listApplications(db, "A");
		expect([after.status, after.notes, after.appliedAt !== null]).toEqual(["applied", "referred", true]);
		const first = after.appliedAt?.getTime();
		await new Promise((r) => setTimeout(r, 5));
		await updateApplication(db, "A", app.id, { status: "applied" });
		expect((await listApplications(db, "A"))[0].appliedAt?.getTime()).toBe(first);
		await expect(updateApplication(db, "A", app.id, { status: "hired!" })).rejects.toThrow();
	});

	it("survives the listing leaving D1 and goes with the user on deletion", async () => {
		await ctx.d1.prepare("delete from listings").run();
		expect(await listApplications(db, "A")).toHaveLength(1);
		await saveProfile(db, "A", { gradYear: 2027, college: "IIT", degree: "BTech", cities: ["Pune"], categories: ["swe"] });
		expect(await getProfile(db, "A")).toMatchObject({ gradYear: 2027, cities: ["Pune"] });
		expect(await getProfile(db, "B")).toBeNull();
		await ctx.d1.prepare("delete from user where id='A'").run();
		for (const t of ["application", "bookmark", "profile"]) {
			expect((await ctx.d1.prepare(`select count(*) n from ${t}`).first<{ n: number }>())?.n).toBe(0);
		}
	});
});
