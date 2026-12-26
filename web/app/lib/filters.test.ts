import { describe, expect, it } from "vitest";
import {
	applyFilters,
	facetCounts,
	hasFilters,
	PAGE,
	parseFilters,
	toggle,
	toSearch,
} from "./filters";
import type { Listing } from "./listing";

const NOW = Date.parse("2026-12-19T12:00:00Z");
const make = (n: number, over: Partial<Listing> = {}): Listing => ({
	id: `x:${n}`,
	company: `Co${n}`,
	company_slug: `co${n}`,
	title: "Software Intern",
	category: "swe",
	cities: ["Bengaluru"],
	is_remote: false,
	url: "https://example.com",
	first_seen: "2026-12-19T10:00:00+00:00",
	date_posted: null,
	batches: [],
	term: "unknown",
	start_year: null,
	duration_months: null,
	status: "open",
	closed_at: null,
	...over,
});
const known = { cities: ["Bengaluru", "Pune"] };
const parse = (qs: string) => parseFilters(new URLSearchParams(qs), known);

const data = [
	make(1),
	make(2, {
		cities: ["Pune"],
		category: "data_ml",
		batches: [2027],
		term: "summer",
		first_seen: "2026-12-10T10:00:00+00:00",
	}),
	make(3, {
		cities: ["Pune", "Bengaluru"],
		batches: [2028],
		first_seen: "2026-11-01T10:00:00+00:00",
	}),
];

describe("parseFilters / toSearch", () => {
	it("round-trips and drops unknown values", () => {
		const f = parse(
			"category=swe&category=nope&city=Pune&batch=2027&posted=7d&sort=company&q= hi ",
		);
		expect(f).toMatchObject({
			category: ["swe"],
			city: ["Pune"],
			posted: "7d",
			sort: "company",
			q: "hi",
		});
		expect(parse(toSearch(f).slice(1))).toEqual(f);
	});
	it("keeps the URL empty at defaults and clamps limit", () => {
		expect(toSearch(parse(""))).toBe("");
		expect(parse("limit=99999").limit).toBe(300);
		expect(parse("limit=-5").limit).toBe(PAGE);
		expect(hasFilters(parse(""))).toBe(false);
		expect(hasFilters(parse("term=summer"))).toBe(true);
	});
	it("toggle switches a value and resets paging", () => {
		const on = toggle(parse("limit=90"), "city", "Pune");
		expect(on.city).toEqual(["Pune"]);
		expect(on.limit).toBe(PAGE);
		expect(toggle(on, "city", "Pune").city).toEqual([]);
	});
});

describe("applyFilters", () => {
	it("filters by facet (any value within a facet), search and recency", () => {
		expect(applyFilters(data, parse("city=Pune"), NOW).map((l) => l.id)).toEqual(["x:2", "x:3"]);
		expect(applyFilters(data, parse("city=Pune&category=swe"), NOW).map((l) => l.id)).toEqual([
			"x:3",
		]);
		expect(applyFilters(data, parse("posted=7d"), NOW).map((l) => l.id)).toEqual(["x:1"]);
		expect(applyFilters(data, parse("q=co2 intern"), NOW).map((l) => l.id)).toEqual(["x:2"]);
	});
	it("ignores an old ?batch= link instead of filtering by it", () => {
		expect(parse("batch=2027")).not.toHaveProperty("batch");
		expect(applyFilters(data, parse("batch=2027"), NOW)).toHaveLength(3);
	});
	it("sorts newest first, or by company", () => {
		expect(applyFilters(data, parse(""), NOW).map((l) => l.id)).toEqual(["x:1", "x:2", "x:3"]);
		expect(applyFilters(data, parse("sort=company"), NOW).map((l) => l.id)).toEqual([
			"x:1",
			"x:2",
			"x:3",
		]);
	});
});

describe("facetCounts", () => {
	it("counts a facet under every other filter, not its own", () => {
		const f = parse("category=swe");
		const cities = Object.fromEntries(
			facetCounts(data, f, "city", NOW).map((c) => [c.value, c.count]),
		);
		expect(cities).toEqual({ Bengaluru: 2, Pune: 1 });
		const cats = Object.fromEntries(
			facetCounts(data, f, "category", NOW).map((c) => [c.value, c.count]),
		);
		expect(cats).toEqual({ swe: 2, data_ml: 1 });
	});
	it('puts "Not stated" after the real terms', () => {
		const terms = facetCounts(
			[make(1), make(2), make(3, { term: "summer" })],
			parse(""),
			"term",
			NOW,
		);
		expect(terms.map((t) => t.value)).toEqual(["summer", "unknown"]);
	});
	it("keeps a selected zero-count value visible", () => {
		expect(facetCounts([], parse("city=Pune"), "city", NOW)).toEqual([{ value: "Pune", count: 0 }]);
	});
});

describe("tech only", () => {
	const mixed = [make(1), make(2, { category: "hr" }), make(3, { category: "other" })];

	it("keeps every tech role and drops the rest", () => {
		const f = parse("category=tech&category=hr");
		expect(f.category).toEqual(["tech"]);
		expect(applyFilters(mixed, f, NOW).map((l) => l.id)).toEqual(["x:1", "x:3"]);
		expect(facetCounts(mixed, f, "category", NOW).map((c) => c.value)).toEqual([
			"swe",
			"other",
			"hr",
		]);
	});

	it("is replaced by a specific role, and replaces one", () => {
		expect(toggle(parse("category=tech"), "category", "hr").category).toEqual(["hr"]);
		expect(toggle(parse("category=hr"), "category", "tech").category).toEqual(["tech"]);
	});
});
