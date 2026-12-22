import { afterEach, describe, expect, it, vi } from "vitest";
import { setHidden } from "~/.server/admin";
import { getDb } from "~/.server/db";
import { applyIngest, forgetListings, readListings } from "~/.server/ingest";
import type { Listing } from "~/lib/listing";
import { makeD1 } from "./helpers/d1";

const L = (n: number): Listing => ({
	id: `greenhouse:acme:${n}`, company: "Acme", company_slug: "acme", title: `Intern ${n}`,
	category: "swe", cities: ["Pune"], is_remote: false, url: `https://example.com/${n}`,
	first_seen: new Date().toISOString(), date_posted: null, batches: [], term: "unknown",
	start_year: null, duration_months: null, status: "open", closed_at: null,
});

afterEach(() => vi.unstubAllGlobals());

describe("readListings", () => {
	it("reads D1 once a minute, and a write is visible at once", async () => {
		const ctx = await makeD1();
		const db = getDb(ctx.d1);
		await applyIngest(db, { listings: [L(1)], health: [] });
		const spy = vi.spyOn(db, "select");
		expect(await readListings(db)).toHaveLength(1);
		await readListings(db);
		expect(spy).toHaveBeenCalledTimes(1);
		await applyIngest(db, { listings: [L(1), L(2)], health: [] });
		expect(await readListings(db)).toHaveLength(2);
		await ctx.dispose?.();
	});

	it("never publishes a listing an admin hid, also after the next ingest", async () => {
		const ctx = await makeD1();
		const db = getDb(ctx.d1);
		await applyIngest(db, { listings: [L(1), L(2)], health: [] });
		await setHidden(db, L(1).id, true);
		expect((await readListings(db)).map((l) => l.id)).toEqual([L(2).id]);
		await applyIngest(db, { listings: [L(1), L(2)], health: [] });
		expect((await readListings(db)).map((l) => l.id)).toEqual([L(2).id]);
		await ctx.dispose?.();
	});

	it("falls back to the public copy when D1 fails, and ignores a bad copy", async () => {
		const ctx = await makeD1();
		const db = getDb(ctx.d1);
		vi.spyOn(db, "select").mockImplementation(() => {
			throw new Error("D1 daily limit");
		});
		forgetListings(db);
		vi.stubGlobal("fetch", async () => Response.json([L(7)]));
		expect((await readListings(db)).map((l) => l.id)).toEqual(["greenhouse:acme:7"]);
		forgetListings(db);
		vi.stubGlobal("fetch", async () => Response.json([{ nope: 1 }]));
		await expect(readListings(db)).rejects.toThrow();
		await ctx.dispose?.();
	});
});
