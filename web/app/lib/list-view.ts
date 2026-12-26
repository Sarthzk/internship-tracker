import type { Item } from "~/components/ListingCard";
import {
	applyFilters,
	FACETS,
	type Facet,
	type FacetCount,
	facetCounts,
	parseFilters,
} from "./filters";
import { groupPostings } from "./group";
import { canMatch, match, type Wanted } from "./match";

/** What /internships shows for one address. It runs on the server for the first view and in the browser
 *  for every filter after that, so both must get the same answer: `now` comes with the data. */
export function listView(
	open: Item[],
	params: URLSearchParams,
	now: number,
	profile: Wanted | null,
) {
	const filters = parseFilters(params, { cities: [...new Set(open.flatMap((l) => l.cities))] });
	const ranked = Boolean(profile && canMatch(profile));
	if (filters.sort === "match" && !ranked) filters.sort = "new";
	const matched = applyFilters(open, filters, now);
	const fit = new Map(
		profile && filters.sort === "match" ? matched.map((l) => [l.id, match(l, profile)]) : [],
	);
	// Stable: equal scores stay newest first.
	if (fit.size) matched.sort((a, b) => (fit.get(b.id)?.score ?? 0) - (fit.get(a.id)?.score ?? 0));
	const facets = Object.fromEntries(
		FACETS.map((f) => [f, facetCounts(open, filters, f, now)]),
	) as Record<Facet, FacetCount[]>;
	const cards = groupPostings(
		fit.size ? matched.map((l) => ({ ...l, why: fit.get(l.id)?.why })) : matched,
	);
	return {
		filters,
		ranked,
		facets,
		total: matched.length,
		items: cards.slice(0, filters.limit),
		left: Math.max(cards.length - filters.limit, 0),
	};
}
