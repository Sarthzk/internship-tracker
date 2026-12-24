import { Link, useFetcher } from "react-router";
import { CATEGORY_LABEL, TERM_LABEL } from "~/lib/filters";
import type { Listing } from "~/lib/listing";

export type Item = Listing & {
	isNew: boolean;
	posted: string;
	companyDate: string | null;
	saved?: boolean | null;
};

function SaveButton({ id, saved }: { id: string; saved: boolean }) {
	const f = useFetcher();
	const on = f.formData ? f.formData.get("intent") === "bookmark" && !saved : saved;
	return (
		<f.Form method="post" action="/api/me">
			<input type="hidden" name="intent" value="bookmark" />
			<input type="hidden" name="listingId" value={id} />
			<button type="submit" className="btn btn-sm" aria-pressed={on}>
				{on ? "Saved" : "Save"}
			</button>
		</f.Form>
	);
}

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
			<div className="listing-main">
				<div className="listing-company">
					{showCompany ? <Link to={`/c/${item.company_slug}`}>{item.company}</Link> : null}
					{item.isNew ? <span className="badge-new">New</span> : null}
					{closed ? <span className="tag">Closed</span> : null}
				</div>
				<h2 className="listing-title">
					<a href={item.url} target="_blank" rel="noopener noreferrer">
						{item.title}
					</a>
				</h2>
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
				{item.companyDate ? <span className="posted">{item.companyDate}</span> : null}
				{item.saved === null || item.saved === undefined ? null : (
					<SaveButton id={item.id} saved={item.saved} />
				)}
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
