import { Link } from "react-router";
import type { livePages } from "~/lib/pages";

export function BrowseLinks({ pages }: { pages: ReturnType<typeof livePages> }) {
	if (pages.length === 0) return null;
	return (
		<nav className="browse" aria-label="Browse by role or city">
			{(["category", "city"] as const).map((facet) => (
				<div key={facet}>
					<h2>{facet === "category" ? "Browse by role" : "Browse by city"}</h2>
					<ul>
						{pages
							.filter((p) => p.facet === facet)
							.map((p) => (
								<li key={p.slug}>
									<Link to={`/internships/${p.slug}`}>{p.label}</Link>{" "}
									<span className="posted">{p.count}</span>
								</li>
							))}
					</ul>
				</div>
			))}
		</nav>
	);
}
