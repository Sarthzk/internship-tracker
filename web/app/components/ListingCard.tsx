import { Bookmark } from "lucide-react";
import { Link, useFetcher, useRouteLoaderData } from "react-router";
import { CATEGORY_LABEL, TERM_LABEL } from "~/lib/filters";
import type { Listing } from "~/lib/listing";
import { useMe } from "~/lib/me";

export type Item = Listing & {
	isNew: boolean;
	posted: string;
	companyDate: string | null;
	/** Why it fits the profile, in the "For you" order. */
	why?: string[];
	/** Official links of further postings of the same role. */
	others?: string[];
	/** The id of every posting on this card: any of them may be the saved one. */
	ids?: string[];
};

function SaveButton({ id, title, saved }: { id: string; title: string; saved: boolean }) {
	const f = useFetcher();
	const on = f.formData ? !saved : saved;
	return (
		<f.Form method="post" action="/api/me">
			<input type="hidden" name="intent" value="bookmark" />
			<input type="hidden" name="listingId" value={id} />
			<button type="submit" className="btn btn-icon" aria-pressed={on} aria-label={`Save ${title}`}>
				<Bookmark size={18} aria-hidden="true" fill={on ? "currentColor" : "none"} />
			</button>
		</f.Form>
	);
}

export function PrepareLink({ id, title }: { id: string; title: string }) {
	return (
		<Link className="btn btn-sm" to={`/kit?role=${encodeURIComponent(id)}`} rel="nofollow">
			Prepare
			<span className="visually-hidden"> an application for {title}</span>
		</Link>
	);
}

function facts(l: Listing): string[] {
	const out = [l.cities.length ? l.cities.join(", ") : "India"];
	if (l.duration_months) out.push(`${l.duration_months} months`);
	else if (l.term !== "unknown") out.push(TERM_LABEL[l.term] ?? l.term);
	if (l.batches.length) out.push(`${l.batches.join(", ")} batch`);
	if (l.start_year) out.push(`Starts ${l.start_year}`);
	if (l.degrees?.length) out.push(l.degrees.join(" / "));
	if (l.stipend) out.push(`Stipend ${l.stipend}`);
	return out;
}

export function ListingCard({ item, showCompany = true }: { item: Item; showCompany?: boolean }) {
	const closed = item.status === "closed";
	const others = item.others ?? [];
	const me = useMe();
	const savedId = item.ids?.find((id) => me.saved.has(id));
	const kit = useRouteLoaderData<{ kit?: boolean }>("root")?.kit;
	return (
		<li className="listing" data-closed={closed}>
			<span className="tile" aria-hidden="true">
				{item.company.charAt(0).toUpperCase()}
			</span>
			<div className="listing-main">
				<div className="listing-company">
					{showCompany ? (
						<Link to={`/c/${item.company_slug}`} prefetch="intent">
							{item.company}
						</Link>
					) : null}
					{item.isNew ? <span className="badge-new">New</span> : null}
					{closed ? <span className="tag">Closed</span> : null}
				</div>
				<h2 className="listing-title">
					<a href={item.url} target="_blank" rel="noopener noreferrer">
						{item.title}
					</a>
				</h2>
				<p className="listing-facts">
					{facts(item).map((t) => (
						<span key={t}>{t}</span>
					))}
				</p>
				{item.skills?.length ? (
					<p className="listing-skills">Skills: {item.skills.join(", ")}</p>
				) : null}
				<div className="tags">
					{item.why?.map((reason) => (
						<span key={reason} className="tag tag-why">
							{reason}
						</span>
					))}
					<span className="tag">{CATEGORY_LABEL[item.category] ?? item.category}</span>
					{others.length ? <span className="tag">{others.length + 1} openings</span> : null}
					{others.map((url, i) => (
						<a key={url} className="opening" href={url} target="_blank" rel="noopener noreferrer">
							Opening {i + 2}
							<span className="visually-hidden">
								{" "}
								of {item.title} at {item.company}, opens in a new tab
							</span>
						</a>
					))}
				</div>
			</div>
			<div className="listing-side">
				<div className="listing-when">
					<span className="posted">{item.posted}</span>
					{item.companyDate ? <span className="posted">{item.companyDate}</span> : null}
				</div>
				<div className="listing-actions">
					{me.user ? (
						<SaveButton id={savedId ?? item.id} title={item.title} saved={Boolean(savedId)} />
					) : (
						<Link
							className="btn btn-icon signed-out"
							to="/login"
							aria-label={`Sign in to save ${item.title}`}
						>
							<Bookmark size={18} aria-hidden="true" />
						</Link>
					)}
					{kit && !closed ? <PrepareLink id={item.id} title={item.title} /> : null}
					{closed ? null : (
						<a
							className="btn btn-primary btn-sm"
							href={item.url}
							target="_blank"
							rel="noopener noreferrer"
						>
							<span>
								Apply<span className="apply-where"> on official site</span>
							</span>
							<span className="visually-hidden">
								{" "}
								for {item.title} at {item.company}, opens in a new tab
							</span>
						</a>
					)}
				</div>
			</div>
		</li>
	);
}
