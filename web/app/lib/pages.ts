import { CITY_NAMES } from "./cities";
import { CATEGORY_LABEL } from "./filters";
import { groupPostings } from "./group";
import type { Listing } from "./listing";

/** A page of its own for one role type or one city, so a search engine has something to show. */
export type RolePage = {
	slug: string;
	facet: "category" | "city";
	value: string;
	label: string;
	heading: string;
};

/** Below this a page is too thin to be worth landing on. */
export const MIN_ROLES = 3;

const roleSlug: Record<string, string> = {
	swe: "software-engineering",
	data_ml: "data-ml",
	quant: "quant",
	hardware: "hardware",
	product: "product",
	core: "core-engineering",
	finance: "finance",
	hr: "human-resources",
	marketing: "marketing-design",
	business: "business-operations",
};

export const ROLE_PAGES: RolePage[] = [
	...Object.entries(roleSlug).map(([value, slug]) => ({
		slug,
		facet: "category" as const,
		value,
		label: CATEGORY_LABEL[value],
		heading: `${CATEGORY_LABEL[value]} internships in India`,
	})),
	...CITY_NAMES.map((city) => ({
		slug: city.toLowerCase(),
		facet: "city" as const,
		value: city,
		label: city,
		heading: city === "Remote" ? "Remote internships in India" : `Internships in ${city}`,
	})),
];

export const inPage = (l: Listing, p: RolePage) =>
	l.status === "open" &&
	(p.facet === "category" ? l.category === p.value : l.cities.includes(p.value));

/** The pages that have enough roles right now, counted as cards (repeat postings are one). */
export const livePages = (all: Listing[]) =>
	ROLE_PAGES.map((page) => ({
		...page,
		count: groupPostings(all.filter((l) => inPage(l, page))).length,
	})).filter((p) => p.count >= MIN_ROLES);
