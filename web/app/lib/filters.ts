import type { Listing } from "./listing";
import { CATEGORIES, TECH_CATEGORIES, TERMS } from "./listing";

/** All filter state lives in the URL, so a filtered view can be shared and survives reload. */
export type Posted = "24h" | "7d" | "30d";
export type Sort = "new" | "company" | "match";
export type Filters = {
	q: string;
	category: string[];
	city: string[];
	term: string[];
	posted: Posted | null;
	sort: Sort;
	limit: number;
};

export const PAGE = 30;
export const MAX_LIMIT = 300;
export const FACETS = ["category", "city", "term"] as const;
export type Facet = (typeof FACETS)[number];

export const CATEGORY_LABEL: Record<string, string> = {
	swe: "Software engineering",
	data_ml: "Data and ML",
	quant: "Quant and trading",
	hardware: "Hardware and silicon",
	product: "Product",
	core: "Core engineering",
	other: "Role not stated",
	finance: "Finance",
	hr: "Human resources",
	marketing: "Marketing and design",
	business: "Business and operations",
	non_tech: "Other fields",
	tech: "Tech only",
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

/** `category=tech` stands for every tech category, so it goes with no other choice. */
export const TECH = "tech";
const isTech = (category: string) => (TECH_CATEGORIES as readonly string[]).includes(category);

const pick = (values: string[], allowed: readonly string[]) =>
	[...new Set(values)].filter((v) => allowed.includes(v));

export function parseFilters(params: URLSearchParams, known: { cities: string[] }): Filters {
	const posted = params.get("posted");
	const limit = Number.parseInt(params.get("limit") ?? "", 10);
	const categories = params.getAll("category");
	return {
		q: (params.get("q") ?? "").trim().slice(0, 80),
		category: categories.includes(TECH) ? [TECH] : pick(categories, CATEGORIES),
		city: pick(params.getAll("city"), known.cities),
		term: pick(params.getAll("term"), TERMS),
		posted: posted === "24h" || posted === "7d" || posted === "30d" ? posted : null,
		// "match" needs a profile: list-view.ts ranks it, or drops it when there is none.
		sort: (["company", "match"] as const).find((s) => s === params.get("sort")) ?? "new",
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
	const others = value === TECH ? [] : f[facet].filter((v) => v !== value && v !== TECH);
	return { ...f, limit: PAGE, [facet]: has ? others : [...others, value] };
}

export const hasFilters = (f: Filters) =>
	Boolean(f.q || f.posted || FACETS.some((facet) => f[facet].length));

function facetValues(l: Listing, facet: Facet): string[] {
	if (facet === "category") return isTech(l.category) ? [l.category, TECH] : [l.category];
	if (facet === "city") return l.cities;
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

export function applyFilters<T extends Listing>(all: T[], f: Filters, now: number): T[] {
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
		for (const v of facetValues(l, facet)) if (v !== TECH) counts.set(v, (counts.get(v) ?? 0) + 1);
	}
	for (const v of f[facet]) if (v !== TECH && !counts.has(v)) counts.set(v, 0);
	const rows = [...counts].map(([value, count]) => ({ value, count }));
	if (facet === "category")
		return rows.sort(
			(a, b) => CATEGORIES.indexOf(a.value as never) - CATEGORIES.indexOf(b.value as never),
		);
	const last = (v: string) => Number(v === "unknown"); // "Not stated" after the real terms
	return rows.sort(
		(a, b) => last(a.value) - last(b.value) || b.count - a.count || a.value.localeCompare(b.value),
	);
}

export const isNew = (l: Listing, now: number) =>
	now - Date.parse(l.first_seen) < 86_400_000 && l.status === "open";
