import { Search } from "lucide-react";
import { Form, Link, useNavigation, useSearchParams } from "react-router";
import { getDb } from "~/.server/db";
import { readPublished } from "~/.server/ingest";
import { BrowseLinks, RoastifyNote } from "~/components/BrowseLinks";
import { FilterBar } from "~/components/FilterBar";
import { type Item, ListingCard } from "~/components/ListingCard";
import { FACETS, type Filters, hasFilters, isNew, PAGE, toSearch } from "~/lib/filters";
import { ages, plural, timeAgo } from "~/lib/format";
import { listView } from "~/lib/list-view";
import { useMe } from "~/lib/me";
import { livePages } from "~/lib/pages";
import { unlessOnlySearchChanged } from "~/lib/revalidate";
import { SITE_NAME, SITE_URL } from "~/lib/site";
import { useLive } from "~/lib/use-live";
import type { Route } from "./+types/listings";

export function meta(_: Route.MetaArgs) {
	return [
		{ title: `Open internships in India | ${SITE_NAME}` },
		{
			name: "description",
			content:
				"Internships in India from official company career pages, checked every 15 minutes. Filter by role, city and term.",
		},
		{ tagName: "link", rel: "canonical", href: `${SITE_URL}/internships` },
	];
}

/** Every open role, not one filtered view: the browser filters, sorts and searches them itself.
 *  shortcut: about 12 KB compressed at ~120 roles; page it on the server again past ~1,000. */
export async function loader({ context }: Route.LoaderArgs) {
	const { listings, at } = await readPublished(getDb(context.cloudflare.env.DB));
	const now = Date.now();
	const open: Item[] = listings
		.filter((l) => l.status === "open")
		.map((l) => ({ ...l, isNew: isNew(l, now), ...ages(l, now) }));
	return { open, now, updated: at ? timeAgo(at, now) : null, browse: livePages(open) };
}

export const shouldRevalidate = unlessOnlySearchChanged;

function SearchForm({ filters }: { filters: Filters }) {
	return (
		<Form method="get" className="searchrow" role="search">
			{FACETS.flatMap((f) =>
				filters[f].map((v) => <input key={`${f}-${v}`} type="hidden" name={f} value={v} />),
			)}
			{filters.posted ? <input type="hidden" name="posted" value={filters.posted} /> : null}
			{filters.sort !== "new" ? <input type="hidden" name="sort" value={filters.sort} /> : null}
			<div className="searchbox">
				<Search size={18} aria-hidden="true" />
				<label className="visually-hidden" htmlFor="q">
					Search company or role
				</label>
				<input
					id="q"
					key={filters.q}
					type="search"
					name="q"
					defaultValue={filters.q}
					placeholder="Search company or role"
					autoComplete="off"
				/>
			</div>
			<button type="submit" className="btn btn-primary">
				Search
			</button>
		</Form>
	);
}

export default function Listings({ loaderData }: Route.ComponentProps) {
	const { open, now, updated, browse } = loaderData;
	const [params] = useSearchParams();
	const navigation = useNavigation();
	const me = useMe();
	const { filters, facets, ranked, total, items, left } = listView(open, params, now, me.profile);
	const openCount = open.length;
	const companyCount = new Set(open.map((l) => l.company_slug)).size;
	const live = useLive();
	const pending = navigation.state === "loading";
	return (
		<main className="container page">
			<div className="page-head">
				<h1>Internships in India</h1>
				<p className="status-line">
					<span>
						<strong className="num">{openCount}</strong> open
					</span>
					<span>
						<strong className="num">{companyCount}</strong>{" "}
						{companyCount === 1 ? "company" : "companies"}
					</span>
					{updated ? <span>Updated {updated}</span> : null}
				</p>
			</div>
			{live.pending > 0 ? (
				<div className="notice-bar" role="status">
					<span>{plural(live.pending, "new internship")}</span>
					<button type="button" className="btn btn-sm btn-primary" onClick={live.show}>
						Show
					</button>
				</div>
			) : null}
			<div className="layout">
				<section aria-label="Internships">
					<div className="toolbar">
						<SearchForm filters={filters} />
						<FilterBar filters={filters} facets={facets} ranked={ranked} />
					</div>
					<div className="results-head">
						<span aria-live="polite">
							{plural(total, "internship")}
							{hasFilters(filters) ? " match" : ""}
						</span>
						{ranked ? (
							<nav className="segmented" aria-label="Order">
								<Link
									to={toSearch({ ...filters, sort: "new", limit: PAGE }) || "."}
									preventScrollReset
									aria-current={filters.sort !== "match"}
								>
									All
								</Link>
								<Link
									to={toSearch({ ...filters, sort: "match", limit: PAGE })}
									preventScrollReset
									aria-current={filters.sort === "match"}
								>
									For you
								</Link>
							</nav>
						) : null}
					</div>
					{filters.sort === "match" ? (
						<p className="notice">
							Best matches for your profile first. <Link to="/account#profile">Change it</Link>
						</p>
					) : null}
					{items.length === 0 ? (
						<div className="empty">
							<h2>
								{hasFilters(filters)
									? "No internships match these filters"
									: "No open internships right now"}
							</h2>
							<p>
								{hasFilters(filters)
									? "Try removing a filter, or get a message the moment a new one opens."
									: "New ones are checked every 15 minutes. Join the Telegram channel to hear about tech roles first."}
							</p>
							<div className="searchrow">
								{hasFilters(filters) ? (
									<Link className="btn" to=".">
										Clear filters
									</Link>
								) : null}
								<Link className="btn btn-primary" to="/alerts">
									Get personal alerts
								</Link>
							</div>
						</div>
					) : (
						<ul className="list" data-pending={pending}>
							{items.map((item) => (
								<ListingCard key={item.id} item={item} />
							))}
						</ul>
					)}
					{left > 0 ? (
						<div className="more">
							<Link
								className="btn"
								to={toSearch({ ...filters, limit: filters.limit + PAGE })}
								preventScrollReset
							>
								Show more ({left} left)
							</Link>
						</div>
					) : null}
					<BrowseLinks pages={browse} />
					<RoastifyNote />
				</section>
			</div>
		</main>
	);
}
