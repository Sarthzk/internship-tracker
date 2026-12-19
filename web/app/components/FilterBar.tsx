import { Link } from "react-router";
import {
	CATEGORY_LABEL,
	type Facet,
	type Filters,
	hasFilters,
	POSTED_LABEL,
	type Posted,
	TERM_LABEL,
	toggle,
	toSearch,
} from "~/lib/filters";
import type { FacetData } from "./FilterPanel";

const ROWS: { facet: Facet; title: string; max?: number }[] = [
	{ facet: "category", title: "Category" },
	{ facet: "city", title: "City", max: 8 },
	{ facet: "batch", title: "Batch" },
	{ facet: "term", title: "Term" },
];

function label(facet: Facet, value: string) {
	if (facet === "category") return CATEGORY_LABEL[value] ?? value;
	if (facet === "term") return TERM_LABEL[value] ?? value;
	if (facet === "batch") return value === "unset" ? "Not stated" : value;
	return value;
}

/** Desktop filter strip: rows of link chips, state in the URL. Hidden below 60rem (the sheet is used there). */
export function FilterBar({ filters, facets }: { filters: Filters; facets: FacetData }) {
	return (
		<section className="bar only-wide" aria-label="Filters">
			{ROWS.map(({ facet, title, max }) => {
				const items = facets[facet].slice(0, max);
				if (!items.length) return null;
				return (
					<div className="bar-row" key={facet}>
						<span className="bar-label">{title}</span>
						{items.map(({ value, count }) => {
							const on = filters[facet].includes(value);
							return (
								<Link
									key={value}
									className="chip"
									to={toSearch(toggle(filters, facet, value)) || "."}
									preventScrollReset
									aria-current={on}
								>
									{label(facet, value)} <span className="count">{count}</span>
								</Link>
							);
						})}
					</div>
				);
			})}
			<div className="bar-row">
				<span className="bar-label">Posted</span>
				{(Object.keys(POSTED_LABEL) as Posted[]).map((p) => {
					const on = filters.posted === p;
					return (
						<Link
							key={p}
							className="chip"
							to={toSearch({ ...filters, posted: on ? null : p, limit: 30 }) || "."}
							preventScrollReset
							aria-current={on}
						>
							{POSTED_LABEL[p]}
						</Link>
					);
				})}
				{hasFilters(filters) ? (
					<Link className="chip" to="." preventScrollReset>
						Clear all
					</Link>
				) : null}
			</div>
		</section>
	);
}
