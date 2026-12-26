import { data, Link, redirect } from "react-router";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { readListings } from "~/.server/ingest";
import { listBookmarks } from "~/.server/personal";
import { BrowseLinks, RoastifyNote } from "~/components/BrowseLinks";
import { type Item, ListingCard } from "~/components/ListingCard";
import { isNew, parseFilters, toSearch } from "~/lib/filters";
import { ages, plural } from "~/lib/format";
import { groupPostings } from "~/lib/group";
import { inPage, livePages, ROLE_PAGES } from "~/lib/pages";
import { SITE_NAME, SITE_URL } from "~/lib/site";
import type { Route } from "./+types/internships";

export function meta({ data }: Route.MetaArgs) {
	if (!data) return [{ title: `Not found | ${SITE_NAME}` }];
	return [
		{ title: `${data.page.heading} | ${SITE_NAME}` },
		{
			name: "description",
			content: `${plural(data.count, "open role")} from official company career pages, checked every 15 minutes.`,
		},
		{ tagName: "link", rel: "canonical", href: `${SITE_URL}/internships/${data.page.slug}` },
	];
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const page = ROLE_PAGES.find((p) => p.slug === params.slug);
	if (!page) throw data("Page not found", { status: 404 });
	const db = getDb(context.cloudflare.env.DB);
	const all = await readListings(db);
	const filtered = toSearch({
		...parseFilters(new URLSearchParams(), { cities: [] }),
		[page.facet]: [page.value],
	});
	const pages = livePages(all);
	// Too few roles today: show the same filter on the full list, and come back when there are more.
	if (!pages.some((p) => p.slug === page.slug)) throw redirect(`/internships${filtered}`);
	const user = await getUser(request, context.cloudflare.env);
	const marked = new Set(user ? (await listBookmarks(db, user.id)).map((b) => b.listingId) : []);
	const now = Date.now();
	const matched = all
		.filter((l) => inPage(l, page))
		.sort((a, b) => b.first_seen.localeCompare(a.first_seen) || a.id.localeCompare(b.id));
	const items = groupPostings(
		matched.map(
			(l): Item => ({
				...l,
				isNew: isNew(l, now),
				...ages(l, now),
				saved: user ? marked.has(l.id) : null,
			}),
		),
	);
	return {
		page,
		items,
		count: items.length,
		companyCount: new Set(matched.map((l) => l.company_slug)).size,
		filtered,
		others: pages.filter((p) => p.slug !== page.slug),
	};
}

export default function Internships({ loaderData }: Route.ComponentProps) {
	const { page, items, count, companyCount, filtered, others } = loaderData;
	return (
		<main className="container page">
			<div className="page-head">
				<p>
					<Link to="/internships">All internships</Link>
				</p>
				<h1>{page.heading}</h1>
				<p className="status-line">
					<span>
						<strong className="num">{count}</strong> open
					</span>
					<span>
						<strong className="num">{companyCount}</strong>{" "}
						{companyCount === 1 ? "company" : "companies"}
					</span>
				</p>
				<p>
					<Link to={`/internships${filtered}`}>Search and filter these</Link> or{" "}
					<Link to="/alerts">get an alert when a new one opens</Link>.
				</p>
			</div>
			<ul className="list">
				{items.map((item) => (
					<ListingCard key={item.id} item={item} />
				))}
			</ul>
			<BrowseLinks pages={others} />
			<RoastifyNote />
		</main>
	);
}
