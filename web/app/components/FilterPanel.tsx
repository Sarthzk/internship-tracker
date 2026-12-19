import { Link } from "react-router";
import {
	CATEGORY_LABEL,
	type Facet,
	type FacetCount,
	type Filters,
	hasFilters,
	POSTED_LABEL,
	type Posted,
	TERM_LABEL,
	toggle,
	toSearch,
} from "~/lib/filters";

export type FacetData = Record<Facet, FacetCount[]>;

const TITLES: Record<Facet, string> = {
	category: "Role type",
	city: "City",
	batch: "Graduation batch",
	term: "Term",
};

function label(facet: Facet, value: string): string {
	if (facet === "category") return CATEGORY_LABEL[value] ?? value;
	if (facet === "term") return TERM_LABEL[value] ?? value;
	if (facet === "batch") return value === "unset" ? "Not stated" : value;
	return value;
}

const ORDER: Facet[] = ["category", "city", "batch", "term"];

export function FilterPanel({ filters, facets }: { filters: Filters; facets: FacetData }) {
	return (
		<div>
			{ORDER.map((facet) =>
				facets[facet].length === 0 ? null : (
					<section className="facet" key={facet}>
						<h2>{TITLES[facet]}</h2>
						<ul>
							{facets[facet].map(({ value, count }) => {
								const on = filters[facet].includes(value);
								return (
									<li key={value}>
										<Link
											to={toSearch(toggle(filters, facet, value)) || "."}
											preventScrollReset
											aria-current={on}
										>
											<span>{label(facet, value)}</span>
											<span className="count">{count}</span>
										</Link>
									</li>
								);
							})}
						</ul>
					</section>
				),
			)}
			<section className="facet">
				<h2>Posted</h2>
				<ul>
					{(Object.keys(POSTED_LABEL) as Posted[]).map((p) => {
						const on = filters.posted === p;
						const next = { ...filters, posted: on ? null : p, limit: 30 };
						return (
							<li key={p}>
								<Link to={toSearch(next) || "."} preventScrollReset aria-current={on}>
									<span>{POSTED_LABEL[p]}</span>
								</Link>
							</li>
						);
					})}
				</ul>
			</section>
			{hasFilters(filters) ? (
				<Link className="btn btn-sm" to="." preventScrollReset>
					Clear all filters
				</Link>
			) : null}
		</div>
	);
}
