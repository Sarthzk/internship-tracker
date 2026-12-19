import { Link } from "react-router";
import { CATEGORY_LABEL, TERM_LABEL } from "~/lib/filters";
import type { Listing } from "~/lib/listing";

export type Item = Listing & { isNew: boolean; posted: string };

function tags(l: Listing): string[] {
	const out = [CATEGORY_LABEL[l.category] ?? l.category];
	if (l.batches.length) out.push(`${l.batches.join(", ")} batch`);
	if (l.duration_months) out.push(`${l.duration_months} months`);
	else if (l.term !== "unknown") out.push(TERM_LABEL[l.term] ?? l.term);
	if (l.start_year) out.push(`Starts ${l.start_year}`);
	return out;
}

export function ListingCard({ item, showCompany = true }: { item: Item; showCompany?: boolean }) {
	const where = item.cities.length ? item.cities.join(", ") : "India";
	const closed = item.status === "closed";
	return (
		<li className="listing" data-closed={closed}>
			<div className="avatar" aria-hidden="true">
				{item.company.slice(0, 1).toUpperCase()}
			</div>
			<div className="listing-main">
				<div className="listing-company">
					{showCompany ? <Link to={`/c/${item.company_slug}`}>{item.company}</Link> : null}
					{item.isNew ? <span className="badge-new">New</span> : null}
					{closed ? <span className="tag">Closed</span> : null}
				</div>
				<h3 className="listing-title">
					<a href={item.url} target="_blank" rel="noopener noreferrer">
						{item.title}
					</a>
				</h3>
				<p className="listing-where">{where}</p>
				<ul className="tags" style={{ listStyle: "none", padding: 0, margin: 0 }}>
					{tags(item).map((t) => (
						<li className="tag" key={t}>
							{t}
						</li>
					))}
				</ul>
			</div>
			<div className="listing-side">
				<span className="posted">{item.posted}</span>
				{closed ? null : (
					<a
						className="btn btn-primary btn-sm"
						href={item.url}
						target="_blank"
						rel="noopener noreferrer"
					>
						Apply on official site
						<span className="visually-hidden">
							{" "}
							for {item.title} at {item.company}, opens in a new tab
						</span>
					</a>
				)}
			</div>
		</li>
	);
}
