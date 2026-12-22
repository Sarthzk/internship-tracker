import { HUB_SHARDS } from "~/lib/hub-shards";
import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "~/.server/db";
import { IngestRefused, applyIngest, readListings } from "~/.server/ingest";
import { sign, verifySignature } from "~/.server/signature";
import { type Listing, ingestSchema, listingSchema } from "~/lib/listing";
import { action } from "~/routes/api.ingest";
import { loader } from "~/routes/api.listings";
import { makeD1 } from "./helpers/d1";

const make = (n: number, over: Partial<Listing> = {}): Listing => ({
	id: `greenhouse:acme:${n}`,
	company: "Acme",
	company_slug: "acme",
	title: "Software Engineer Intern",
	category: "swe",
	cities: ["Bengaluru"],
	is_remote: false,
	url: `https://example.com/${n}`,
	first_seen: `2026-12-0${(n % 9) + 1}T10:00:00+00:00`,
	date_posted: null,
	batches: [],
	term: "unknown",
	start_year: null,
	duration_months: null,
	status: "open",
	closed_at: null,
	...over,
});
const many = (count: number) => Array.from({ length: count }, (_, i) => make(i + 1));
const health = { company_slug: "acme", last_success: "2026-12-19", consecutive_failures: 0, last_error: null, last_count: 3, zero_since: null, failure_alerted: false };

let ctx: Awaited<ReturnType<typeof makeD1>>;
beforeEach(async () => {
	await ctx?.dispose();
	ctx = await makeD1();
});
afterAll(() => ctx?.dispose());

describe("contract with the Python tracker", () => {
	it("accepts the real data/site.json", () => {
		const records = JSON.parse(readFileSync("../data/site.json", "utf8"));
		expect(records.length).toBeGreaterThan(0);
		const parsed = ingestSchema.safeParse({ listings: records, health: [] });
		expect(parsed.error?.issues.slice(0, 3)).toBeUndefined();
	});
	it("rejects non-https links", () => {
		expect(listingSchema.safeParse(make(1, { url: "http://example.com/x" })).success).toBe(false);
	});
});

describe("signature", () => {
	it("verifies a good one and rejects tampering, stale and malformed", async () => {
		const sig = await sign("k", 1000, "{}");
		expect(await verifySignature("k", "1000", sig, "{}", 1000)).toBe(true);
		expect(await verifySignature("k", "1000", sig, "{ }", 1000)).toBe(false);
		expect(await verifySignature("other", "1000", sig, "{}", 1000)).toBe(false);
		expect(await verifySignature("k", "1000", sig, "{}", 1000 + 301)).toBe(false);
		expect(await verifySignature("k", "1000", "zz", "{}", 1000)).toBe(false);
		expect(await verifySignature("", "1000", sig, "{}", 1000)).toBe(false);
		expect(await verifySignature("k", null, sig, "{}", 1000)).toBe(false);
	});
});

describe("applyIngest", () => {
	it("inserts, is idempotent, updates, removes and keeps hidden", async () => {
		const db = getDb(ctx.d1);
		const first = await applyIngest(db, { listings: many(3), health: [health] }, "t1");
		expect(first.newIds).toHaveLength(3);

		const again = await applyIngest(db, { listings: many(3), health: [health] }, "t2");
		expect(again).toMatchObject({ newIds: [], changed: 0, removed: 0 });
		expect((await ctx.d1.prepare("select count(*) c from ingest_log").first<{ c: number }>())?.c).toBe(1);

		const changed = many(3);
		changed[0] = make(1, { status: "closed", closed_at: "2026-12-10" });
		const upd = await applyIngest(db, { listings: changed, health: [health] }, "t3");
		expect(upd).toMatchObject({ newIds: [], changed: 1 });

		await ctx.d1.prepare("update listings set hidden = 1 where id = ?").bind("greenhouse:acme:2").run();
		await applyIngest(db, { listings: many(3), health: [health] }, "t4");
		const visible = await readListings(db);
		expect(visible.map((l) => l.id)).not.toContain("greenhouse:acme:2");

		const removed = await applyIngest(db, { listings: many(3).slice(0, 2), health: [health] }, "t5");
		expect(removed.removed).toBe(1);
	});

	it("refuses a payload that would wipe most of the data", async () => {
		const db = getDb(ctx.d1);
		await applyIngest(db, { listings: many(30), health: [] });
		await expect(applyIngest(db, { listings: many(5), health: [] })).rejects.toBeInstanceOf(IngestRefused);
		expect((await readListings(db)).length).toBe(30);
	});

	it("returns newest first with the same shape it was given", async () => {
		const db = getDb(ctx.d1);
		await applyIngest(db, { listings: many(4), health: [] });
		const rows = await readListings(db);
		expect(rows[0]).toEqual(many(4).sort((a, b) => b.first_seen.localeCompare(a.first_seen))[0]);
	});
});

describe("routes", () => {
	const env = () => ({ DB: ctx.d1, INGEST_SECRET: "k" }) as unknown as Env;
	const post = async (body: string, headers: Record<string, string> = {}) => {
		const ts = Math.floor(Date.now() / 1000);
		const request = new Request("https://site.test/api/ingest", {
			method: "POST",
			body,
			headers: { "X-Timestamp": String(ts), "X-Signature": await sign("k", ts, body), ...headers },
		});
		return action({ request, context: { cloudflare: { env: env() } } } as never);
	};

	it("accepts a signed payload and serves it back", async () => {
		const res = await post(JSON.stringify({ listings: many(2), health: [health] }));
		expect(res.status).toBe(200);
		const served = await loader({ context: { cloudflare: { env: env() } } } as never);
		expect((await served.json()) as Listing[]).toHaveLength(2);
		expect(served.headers.get("Cache-Control")).toContain("s-maxage");
	});
	it("rejects unsigned, bad json and invalid payloads", async () => {
		const unsigned = new Request("https://site.test/api/ingest", { method: "POST", body: "{}" });
		const res = await action({ request: unsigned, context: { cloudflare: { env: env() } } } as never);
		expect(res.status).toBe(401);
		expect((await post("not json")).status).toBe(400);
		expect((await post(JSON.stringify({ listings: [{ id: 1 }], health: [] }))).status).toBe(400);
	});
	it("answers 409 when the payload looks like a wipe", async () => {
		await post(JSON.stringify({ listings: many(30), health: [] }));
		expect((await post(JSON.stringify({ listings: many(2), health: [] }))).status).toBe(409);
	});
});

describe("hub notification", async () => {
	const { notifyHub } = await import("~/.server/hub");
	it("broadcasts the new count, and never throws when the hub is missing or broken", async () => {
		const calls: number[] = [];
		const jobs: Promise<unknown>[] = [];
		const hub = { idFromName: () => "id", get: () => ({ broadcast: async (n: number) => calls.push(n) }) };
		notifyHub({ LISTINGS_HUB: hub as never }, { waitUntil: (p) => jobs.push(p) }, 3);
		await Promise.all(jobs);
		expect(calls).toEqual(Array(HUB_SHARDS).fill(3)); // every shard, once
		notifyHub({}, undefined, 3);
		notifyHub({ LISTINGS_HUB: { idFromName: () => "x", get: () => ({ broadcast: async () => { throw new Error("down"); } }) } as never }, { waitUntil: (p) => jobs.push(p) }, 1);
		await expect(Promise.all(jobs)).resolves.toBeDefined();
		notifyHub({ LISTINGS_HUB: hub as never }, undefined, 0);
		expect(calls).toHaveLength(HUB_SHARDS);
	});
});
