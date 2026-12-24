import { data, Link } from "react-router";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { readListings } from "~/.server/ingest";
import { listBookmarks } from "~/.server/personal";
import { type Item, ListingCard } from "~/components/ListingCard";
import { isNew } from "~/lib/filters";
import { ages, plural } from "~/lib/format";
import { groupPostings } from "~/lib/group";
import { SITE_NAME } from "~/lib/site";
import type { Route } from "./+types/company";

export function meta({ data }: Route.MetaArgs) {
	if (!data) return [{ title: `Not found | ${SITE_NAME}` }];
	return [
		{ title: `${data.company} internships in India | ${SITE_NAME}` },
		{
			name: "description",
			content: `${plural(data.openCount, "open internship")} at ${data.company} in India, from the official careers page.`,
		},
	];
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
	const db = getDb(context.cloudflare.env.DB);
	const all = (await readListings(db)).filter((l) => l.company_slug === params.slug);
	if (all.length === 0) throw data("Company not found", { status: 404 });
	const user = await getUser(request, context.cloudflare.env);
	const marked = new Set(user ? (await listBookmarks(db, user.id)).map((b) => b.listingId) : []);
	const now = Date.now();
	const decorate = (l: (typeof all)[number]): Item => ({
		...l,
		isNew: isNew(l, now),
		...ages(l, now),
		saved: user ? marked.has(l.id) : null,
	});
	return {
		company: all[0].company,
		openCount: all.filter((l) => l.status === "open").length,
		open: groupPostings(all.filter((l) => l.status === "open").map(decorate)),
		closed: groupPostings(all.filter((l) => l.status === "closed").map(decorate)),
	};
}

export default function Company({ loaderData }: Route.ComponentProps) {
	const { company, open, openCount, closed } = loaderData;
	return (
		<main className="container page">
			<div className="page-head">
				<p>
					<Link to="/companies">All companies</Link>
				</p>
				<h1>{company}</h1>
				<p className="status-line">
					<span>
						<strong className="num">{openCount}</strong> open in India
					</span>
				</p>
			</div>
			{open.length ? (
				<ul className="list">
					{open.map((item) => (
						<ListingCard key={item.id} item={item} showCompany={false} />
					))}
				</ul>
			) : (
				<div className="empty">
					<h2>Nothing open right now</h2>
					<p>We check {company} every 15 minutes. Recently closed postings are below.</p>
				</div>
			)}
			{closed.length ? (
				<details style={{ marginTop: "var(--space-lg)" }}>
					<summary>Recently closed ({closed.length})</summary>
					<ul className="list" style={{ marginTop: "var(--space-sm)" }}>
						{closed.map((item) => (
							<ListingCard key={item.id} item={item} showCompany={false} />
						))}
					</ul>
				</details>
			) : null}
		</main>
	);
}
