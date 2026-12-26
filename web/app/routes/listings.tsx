import { Search } from "lucide-react";
import { Form, Link, useNavigation } from "react-router";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { readPublished } from "~/.server/ingest";
import { getProfile } from "~/.server/personal";
import { BrowseLinks, RoastifyNote } from "~/components/BrowseLinks";
import { type FacetData, FilterBar } from "~/components/FilterBar";
import { type Item, ListingCard } from "~/components/ListingCard";
import {
	applyFilters,
	FACETS,
	type Filters,
	facetCounts,
	hasFilters,
	isNew,
	PAGE,
	parseFilters,
	toSearch,
} from "~/lib/filters";
import { ages, plural, timeAgo } from "~/lib/format";
import { groupPostings } from "~/lib/group";
import { canMatch, match } from "~/lib/match";
import { useMe } from "~/lib/me";
import { livePages } from "~/lib/pages";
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

export async function loader({ request, context }: Route.LoaderArgs) {
	const db = getDb(context.cloudflare.env.DB);
	// Only "For you" is personal; every other view is one copy shared by all (workers/page-cache.ts).
	const forYou = new URL(request.url).searchParams.get("sort") === "match";
	const user = forYou ? await getUser(request, context.cloudflare.env) : null;
	const [{ listings: all, at: ingested }, prof] = await Promise.all([
		readPublished(db),
		user ? getProfile(db, user.id) : null,
	]);
	const now = Date.now();
	const open = all.filter((l) => l.status === "open");
	const known = {
		cities: [...new Set(open.flatMap((l) => l.cities))],
	};
	const filters = parseFilters(new URL(request.url).searchParams, known);
	const ranked = Boolean(prof && canMatch(prof));
	if (filters.sort === "match" && !ranked) filters.sort = "new";
	const matched = applyFilters(open, filters, now);
	const fit = new Map(
		prof && filters.sort === "match" ? matched.map((l) => [l.id, match(l, prof)]) : [],
	);
	// Stable: equal scores stay newest first.
	if (fit.size) matched.sort((a, b) => (fit.get(b.id)?.score ?? 0) - (fit.get(a.id)?.score ?? 0));
	const facets = Object.fromEntries(
		FACETS.map((f) => [f, facetCounts(open, filters, f, now)]),
	) as FacetData;
	const decorated: Item[] = matched.map((l) => ({
		...l,
		isNew: isNew(l, now),
		...ages(l, now),
		why: fit.get(l.id)?.why,
	}));
	const cards = groupPostings(decorated);
	return {
		items: cards.slice(0, filters.limit),
		left: Math.max(cards.length - filters.limit, 0),
		total: matched.length,
		openCount: open.length,
		companyCount: new Set(open.map((l) => l.company_slug)).size,
		updated: ingested ? timeAgo(ingested, now) : null,
		filters,
		facets,
		ranked,
		browse: livePages(open),
	};
}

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
	const { items, left, total, openCount, companyCount, updated, filters, facets, ranked, browse } =
		loaderData;
	const navigation = useNavigation();
	const me = useMe();
	const sortable = ranked || me.ranked;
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
						<FilterBar filters={filters} facets={facets} ranked={sortable} />
					</div>
					<div className="results-head">
						<span aria-live="polite">
							{plural(total, "internship")}
							{hasFilters(filters) ? " match" : ""}
						</span>
						{sortable ? (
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
