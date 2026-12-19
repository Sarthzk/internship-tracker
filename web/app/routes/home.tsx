import { Search } from "lucide-react";
import { Form, Link, useNavigation } from "react-router";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { lastIngestAt, readListings } from "~/.server/ingest";
import { getProfile, listBookmarks } from "~/.server/personal";
import { FilterBar } from "~/components/FilterBar";
import type { FacetData } from "~/components/FilterPanel";
import { FilterSheet } from "~/components/FilterSheet";
import { type Item, ListingCard } from "~/components/ListingCard";
import {
	applyFilters,
	CATEGORY_LABEL,
	FACETS,
	type Filters,
	facetCounts,
	hasFilters,
	isNew,
	PAGE,
	parseFilters,
	toSearch,
} from "~/lib/filters";
import { plural, timeAgo } from "~/lib/format";
import { SITE_NAME, TELEGRAM_URL } from "~/lib/site";
import { useLive } from "~/lib/use-live";
import type { Route } from "./+types/home";

export function meta(_: Route.MetaArgs) {
	return [
		{ title: `${SITE_NAME}: new tech internships in India` },
		{
			name: "description",
			content:
				"Tech internships in India from official company career pages, checked every 15 minutes. Filter by role, city and batch.",
		},
	];
}

export function headers() {
	return { "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=120" };
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const db = getDb(context.cloudflare.env.DB);
	const user = await getUser(request, context.cloudflare.env);
	const [all, ingested, marks, prof] = await Promise.all([
		readListings(db),
		lastIngestAt(db),
		user ? listBookmarks(db, user.id) : Promise.resolve(null),
		user ? getProfile(db, user.id) : Promise.resolve(null),
	]);
	const marked = new Set(marks?.map((b) => b.listingId));
	const now = Date.now();
	const open = all.filter((l) => l.status === "open");
	const known = {
		cities: [...new Set(open.flatMap((l) => l.cities))],
		batches: [...new Set(open.flatMap((l) => l.batches.map(String)))],
	};
	const filters = parseFilters(new URL(request.url).searchParams, known);
	const matched = applyFilters(open, filters, now);
	const facets = Object.fromEntries(
		FACETS.map((f) => [f, facetCounts(open, filters, f, now)]),
	) as FacetData;
	const items: Item[] = matched.slice(0, filters.limit).map((l) => ({
		...l,
		isNew: isNew(l, now),
		posted: timeAgo(l.date_posted ?? l.first_seen, now),
		saved: user ? marked.has(l.id) : null,
	}));
	return {
		items,
		total: matched.length,
		openCount: open.length,
		companyCount: new Set(open.map((l) => l.company_slug)).size,
		updated: ingested ? timeAgo(ingested, now) : null,
		filters,
		facets,
		forYou: prof
			? toSearch({
					...filters,
					city: prof.cities.filter((c) => known.cities.includes(c)),
					category: prof.categories,
					batch:
						prof.gradYear && known.batches.includes(String(prof.gradYear))
							? [String(prof.gradYear)]
							: [],
					limit: PAGE,
				})
			: null,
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
			<label className="visually-hidden" htmlFor="q">
				Search company or role
			</label>
			<input
				id="q"
				className="field"
				type="search"
				name="q"
				defaultValue={filters.q}
				placeholder="Search company or role"
				autoComplete="off"
			/>
			<button type="submit" className="btn btn-primary" aria-label="Search">
				<Search size={16} aria-hidden="true" />
				<span>Search</span>
			</button>
		</Form>
	);
}

export default function Home({ loaderData }: Route.ComponentProps) {
	const { items, total, openCount, companyCount, updated, filters, facets, forYou } = loaderData;
	const navigation = useNavigation();
	const live = useLive();
	const pending = navigation.state === "loading";
	const more = total > items.length;
	const sortTo = toSearch({ ...filters, sort: filters.sort === "new" ? "company" : "new" }) || ".";
	return (
		<main className="container page">
			<div className="page-head">
				<h1>Tech internships in India</h1>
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
						<FilterBar filters={filters} facets={facets} />
						<nav className="chips only-small" aria-label="Role type">
							{facets.category.map(({ value, count }) => {
								const on = filters.category.includes(value);
								const next = {
									...filters,
									limit: PAGE,
									category: on
										? filters.category.filter((v) => v !== value)
										: [...filters.category, value],
								};
								return (
									<Link
										key={value}
										className="chip"
										to={toSearch(next) || "."}
										preventScrollReset
										aria-current={on}
									>
										{CATEGORY_LABEL[value] ?? value} <span className="count">{count}</span>
									</Link>
								);
							})}
						</nav>
						<div className="searchrow only-small">
							<FilterSheet filters={filters} facets={facets} total={total} />
						</div>
					</div>
					<div className="results-head" aria-live="polite">
						<span>
							{plural(total, "internship")}
							{hasFilters(filters) ? " match" : ""}
						</span>
						{forYou ? (
							<Link className="btn btn-sm" to={forYou || "."} preventScrollReset>
								For you
							</Link>
						) : null}
						<Link className="btn btn-sm" to={sortTo} preventScrollReset>
							Sort: {filters.sort === "new" ? "Newest" : "Company A to Z"}
						</Link>
					</div>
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
									: "New ones are checked every 15 minutes. Join the channel to hear first."}
							</p>
							<div className="searchrow">
								{hasFilters(filters) ? (
									<Link className="btn" to=".">
										Clear filters
									</Link>
								) : null}
								<a className="btn btn-primary" href={TELEGRAM_URL} rel="noopener noreferrer">
									Get Telegram alerts
								</a>
							</div>
						</div>
					) : (
						<ul className="list" data-pending={pending}>
							{items.map((item) => (
								<ListingCard key={item.id} item={item} />
							))}
						</ul>
					)}
					{more ? (
						<div className="more">
							<Link
								className="btn"
								to={toSearch({ ...filters, limit: filters.limit + PAGE })}
								preventScrollReset
							>
								Show more ({total - items.length} left)
							</Link>
						</div>
					) : null}
				</section>
			</div>
		</main>
	);
}
