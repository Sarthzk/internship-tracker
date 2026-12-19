import type { Listing } from "./listing";
import { CATEGORIES, TERMS } from "./listing";

/** All filter state lives in the URL, so a filtered view can be shared and survives reload. */
export type Posted = "24h" | "7d" | "30d";
export type Sort = "new" | "company";
export type Filters = {
	q: string;
	category: string[];
	city: string[];
	batch: string[]; // "2027" ... or "unset" (batch not stated)
	term: string[];
	posted: Posted | null;
	sort: Sort;
	limit: number;
};

export const PAGE = 30;
export const MAX_LIMIT = 300;
export const FACETS = ["category", "city", "batch", "term"] as const;
export type Facet = (typeof FACETS)[number];

export const CATEGORY_LABEL: Record<string, string> = {
	swe: "Software engineering",
	data_ml: "Data and ML",
	quant: "Quant and trading",
	hardware: "Hardware and silicon",
	product: "Product",
	core: "Core engineering",
	other: "Other",
};
export const TERM_LABEL: Record<string, string> = {
	summer: "Summer",
	winter: "Winter",
	six_month: "6 months",
	other: "Other term",
	unknown: "Not stated",
};
export const POSTED_LABEL: Record<Posted, string> = {
	"24h": "Last 24 hours",
	"7d": "Last 7 days",
	"30d": "Last 30 days",
};
const POSTED_MS: Record<Posted, number> = {
	"24h": 86_400_000,
	"7d": 7 * 86_400_000,
	"30d": 30 * 86_400_000,
};

const pick = (values: string[], allowed: readonly string[]) =>
	[...new Set(values)].filter((v) => allowed.includes(v));

export function parseFilters(
	params: URLSearchParams,
	known: { cities: string[]; batches: string[] },
): Filters {
	const posted = params.get("posted");
	const limit = Number.parseInt(params.get("limit") ?? "", 10);
	return {
		q: (params.get("q") ?? "").trim().slice(0, 80),
		category: pick(params.getAll("category"), CATEGORIES),
		city: pick(params.getAll("city"), known.cities),
		batch: pick(params.getAll("batch"), [...known.batches, "unset"]),
		term: pick(params.getAll("term"), TERMS),
		posted: posted === "24h" || posted === "7d" || posted === "30d" ? posted : null,
		sort: params.get("sort") === "company" ? "company" : "new",
		limit: Number.isFinite(limit) ? Math.min(Math.max(limit, PAGE), MAX_LIMIT) : PAGE,
	};
}

export function toSearch(f: Filters): string {
	const p = new URLSearchParams();
	if (f.q) p.set("q", f.q);
	for (const facet of FACETS) for (const v of f[facet]) p.append(facet, v);
	if (f.posted) p.set("posted", f.posted);
	if (f.sort !== "new") p.set("sort", f.sort);
	if (f.limit !== PAGE) p.set("limit", String(f.limit));
	const s = p.toString();
	return s ? `?${s}` : "";
}

/** The same filters with one value switched on or off (and paging reset). */
export function toggle(f: Filters, facet: Facet, value: string): Filters {
	const has = f[facet].includes(value);
	return {
		...f,
		limit: PAGE,
		[facet]: has ? f[facet].filter((v) => v !== value) : [...f[facet], value],
	};
}

export const hasFilters = (f: Filters) =>
	Boolean(f.q || f.posted || FACETS.some((facet) => f[facet].length));

const batchKeys = (l: Listing) => (l.batches.length ? l.batches.map(String) : ["unset"]);

function facetValues(l: Listing, facet: Facet): string[] {
	if (facet === "category") return [l.category];
	if (facet === "city") return l.cities;
	if (facet === "batch") return batchKeys(l);
	return [l.term];
}

const matchesFacet = (l: Listing, f: Filters, facet: Facet) =>
	f[facet].length === 0 || facetValues(l, facet).some((v) => f[facet].includes(v));

function matches(l: Listing, f: Filters, now: number, skip?: Facet): boolean {
	if (f.q) {
		const hay = `${l.company} ${l.title} ${l.cities.join(" ")}`.toLowerCase();
		if (
			!f.q
				.toLowerCase()
				.split(/\s+/)
				.every((word) => hay.includes(word))
		)
			return false;
	}
	if (f.posted && now - Date.parse(l.date_posted ?? l.first_seen) > POSTED_MS[f.posted])
		return false;
	return FACETS.every((facet) => facet === skip || matchesFacet(l, f, facet));
}

export function applyFilters(all: Listing[], f: Filters, now: number): Listing[] {
	const out = all.filter((l) => matches(l, f, now));
	return f.sort === "company"
		? out.sort((a, b) => a.company.localeCompare(b.company) || a.title.localeCompare(b.title))
		: out.sort((a, b) => b.first_seen.localeCompare(a.first_seen) || a.id.localeCompare(b.id));
}

export type FacetCount = { value: string; count: number };

/** Counts for one facet given every OTHER active filter, so a count says what choosing it gives. */
export function facetCounts(all: Listing[], f: Filters, facet: Facet, now: number): FacetCount[] {
	const counts = new Map<string, number>();
	for (const l of all) {
		if (!matches(l, f, now, facet)) continue;
		for (const v of facetValues(l, facet)) counts.set(v, (counts.get(v) ?? 0) + 1);
	}
	for (const v of f[facet]) if (!counts.has(v)) counts.set(v, 0);
	const rows = [...counts].map(([value, count]) => ({ value, count }));
	if (facet === "batch") {
		return rows.sort((a, b) =>
			a.value === "unset" ? 1 : b.value === "unset" ? -1 : a.value.localeCompare(b.value),
		);
	}
	if (facet === "category")
		return rows.sort(
			(a, b) => CATEGORIES.indexOf(a.value as never) - CATEGORIES.indexOf(b.value as never),
		);
	return rows.sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

export const isNew = (l: Listing, now: number) =>
	now - Date.parse(l.first_seen) < 86_400_000 && l.status === "open";
