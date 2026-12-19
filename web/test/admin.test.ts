import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminOverview, assertAdmin, searchListings, setHidden } from "~/.server/admin";
import { getDb } from "~/.server/db";
import { applyIngest, readListings } from "~/.server/ingest";
import type { Listing } from "~/lib/listing";
import { makeD1 } from "./helpers/d1";

const L = (n: number): Listing => ({
	id: `greenhouse:acme:${n}`, company: "Acme", company_slug: "acme", title: `Intern ${n}`, category: "swe", cities: ["Pune"],
	is_remote: false, url: `https://example.com/${n}`, first_seen: new Date().toISOString(), date_posted: null, batches: [], term: "unknown",
	start_year: null, duration_months: null, status: "open", closed_at: null,
});

let ctx: Awaited<ReturnType<typeof makeD1>>;
beforeAll(async () => {
	ctx = await makeD1();
});
afterAll(() => ctx.dispose());

describe("admin", () => {
	it("answers 404 to anonymous visitors and non-admins, and lets an admin through", () => {
		expect(() => assertAdmin(null)).toThrowError();
		for (const u of [null, { role: "user" }]) {
			try {
				assertAdmin(u);
			} catch (e) {
				expect(e).toMatchObject({ init: { status: 404 } });
			}
		}
		expect(assertAdmin({ role: "admin" })).toEqual({ role: "admin" });
	});

	it("hides a listing from the public read but keeps it in admin search", async () => {
		const db = getDb(ctx.d1);
		await applyIngest(db, { listings: [L(1), L(2)], health: [] });
		await setHidden(db, L(1).id, true);
		expect((await readListings(db)).map((l) => l.id)).toEqual([L(2).id]);
		expect((await searchListings(db, "Intern")).map((l) => l.hidden)).toContain(true);
		await applyIngest(db, { listings: [L(1), L(2)], health: [] }); // a later ingest keeps it hidden
		expect((await readListings(db)).map((l) => l.id)).toEqual([L(2).id]);
		const o = await adminOverview(db);
		expect(o.users).toBe(0);
		expect(o.open).toBe(2);
	});
});
