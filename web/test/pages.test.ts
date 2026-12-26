import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "~/.server/db";
import { applyIngest } from "~/.server/ingest";
import { listView } from "~/lib/list-view";
import type { Listing } from "~/lib/listing";
import { loader as company } from "~/routes/company";
import { loader as home } from "~/routes/home";
import { loader as listings } from "~/routes/listings";
import { loader as robots } from "~/routes/robots";
import { loader as sitemap } from "~/routes/sitemap";
import { makeD1 } from "./helpers/d1";

const make = (n: number, over: Partial<Listing> = {}): Listing => ({
	id: `greenhouse:acme:${n}`,
	company: n % 2 ? "Acme" : "Beta",
	company_slug: n % 2 ? "acme" : "beta",
	title: `Intern ${n}`,
	category: n % 2 ? "swe" : "data_ml",
	cities: n % 2 ? ["Bengaluru"] : ["Pune"],
	is_remote: false,
	url: `https://example.com/${n}`,
	first_seen: new Date(Date.now() - n * 3_600_000).toISOString(),
	date_posted: null,
	batches: n === 1 ? [2027] : [],
	term: "unknown",
	start_year: null,
	duration_months: null,
	status: "open",
	closed_at: null,
	...over,
});

let ctx: Awaited<ReturnType<typeof makeD1>>;
const env = () => ({ DB: ctx.d1 }) as unknown as Env;
const call = (loader: unknown, url: string, params: Record<string, string> = {}) =>
	(loader as (a: unknown) => Promise<unknown>)({
		request: new Request(url),
		params,
		context: { cloudflare: { env: env() } },
	});

beforeAll(async () => {
	ctx = await makeD1();
	await applyIngest(getDb(ctx.d1), {
		listings: [...[1, 2, 3, 4].map((n) => make(n)), make(5, { status: "closed", closed_at: "2026-12-10" })],
		health: [],
	});
});
afterAll(() => ctx.dispose());

describe("internships list", () => {
	const view = async (query: string, profile: Parameters<typeof listView>[3] = null) => {
		const d = (await call(listings, "https://x.test/internships")) as Awaited<ReturnType<typeof listings>>;
		return { ...d, ...listView(d.open, new URLSearchParams(query), d.now, profile) };
	};
	it("lists open internships newest first with facet counts and a freshness label", async () => {
		const d = await view("");
		expect(d.total).toBe(4);
		expect(d.items.map((i) => i.id)).toEqual([1, 2, 3, 4].map((n) => `greenhouse:acme:${n}`));
		expect(d.items[0].isNew).toBe(true);
		expect(d.updated).toBe("just now");
		expect(d.facets.city.map((c) => [c.value, c.count])).toEqual([["Bengaluru", 2], ["Pune", 2]]);
	});
	it("filters from the URL and drops unknown values", async () => {
		const d = await view("city=Pune&category=swe&city=Nowhere");
		expect(d.filters.city).toEqual(["Pune"]);
		expect(d.total).toBe(0);
		expect((await view("batch=2027")).total).toBe(4); // the removed batch filter is ignored
	});
	it("puts the best fit first for a profile, and ignores For you without one", async () => {
		const pune = { gradYear: null, degree: null, cities: ["Pune"], categories: [] };
		const d = await view("sort=match", pune);
		expect(d.items[0].cities).toEqual(["Pune"]);
		expect(d.items[0].why).toEqual(["Your city"]);
		expect((await view("sort=match")).filters.sort).toBe("new");
	});
});

describe("landing page loader", () => {
	it("shows the newest role of each company, never a closed one, and nothing personal", async () => {
		const d = (await call(home, "https://x.test/")) as Awaited<ReturnType<typeof home>>;
		expect(d.newest.map((l) => l.title)).toEqual(["Intern 1", "Intern 2"]);
		expect([d.openCount, d.companyCount]).toEqual([4, 2]);
	});
});

describe("company, sitemap, robots", () => {
	it("splits open and closed, and 404s an unknown company", async () => {
		const d = (await call(company, "https://x.test/c/acme", { slug: "acme" })) as Awaited<ReturnType<typeof company>>;
		expect(d.company).toBe("Acme");
		expect(d.open).toHaveLength(2);
		expect(d.closed).toHaveLength(1);
		await expect(call(company, "https://x.test/c/nope", { slug: "nope" })).rejects.toMatchObject({ init: { status: 404 } });
	});
	it("sitemap lists home and companies; robots keeps the API out", async () => {
		const xml = await ((await call(sitemap, "https://x.test/sitemap.xml")) as Response).text();
		expect(xml).toContain("<loc>https://x.test/c/acme</loc>");
		expect(xml).toContain("<loc>https://x.test/c/beta</loc>");
		const txt = await ((await call(robots, "https://x.test/robots.txt")) as Response).text();
		expect(txt).toContain("Disallow: /api/");
	});
});
