import { Link } from "react-router";
import type { livePages } from "~/lib/pages";
import { usePrefetch } from "~/lib/preload";
import { ROASTIFY_URL } from "~/lib/site";

export function BrowseLinks({ pages }: { pages: ReturnType<typeof livePages> }) {
	const prefetch = usePrefetch();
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
									<Link to={`/internships/${p.slug}`} prefetch={prefetch}>
										{p.label}
									</Link>{" "}
									<span className="posted">{p.count}</span>
								</li>
							))}
					</ul>
				</div>
			))}
		</nav>
	);
}

export function RoastifyNote() {
	return (
		<p className="notice aside-note">
			Need a break?{" "}
			<a href={ROASTIFY_URL} target="_blank" rel="noopener noreferrer">
				Get your resume or GitHub roasted on Roastify
			</a>
			, free. It is another project by the maker of ZeroYOE.
		</p>
	);
}
