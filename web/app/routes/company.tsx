import { data, Link } from "react-router";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { readHistory, readListings } from "~/.server/ingest";
import { listBookmarks } from "~/.server/personal";
import { type Item, ListingCard } from "~/components/ListingCard";
import { isNew } from "~/lib/filters";
import { ages, monthName, plural } from "~/lib/format";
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
	const [user, history] = await Promise.all([
		getUser(request, context.cloudflare.env),
		readHistory(db, params.slug),
	]);
	const marked = new Set(user ? (await listBookmarks(db, user.id)).map((b) => b.listingId) : []);
	const now = Date.now();
	const decorate = (l: (typeof all)[number]): Item => ({
		...l,
		isNew: isNew(l, now),
		...ages(l, now),
		saved: user ? marked.has(l.id) : null,
	});
	return {
		history,
		company: all[0].company,
		openCount: all.filter((l) => l.status === "open").length,
		open: groupPostings(all.filter((l) => l.status === "open").map(decorate)),
		closed: groupPostings(all.filter((l) => l.status === "closed").map(decorate)),
	};
}

export default function Company({ loaderData }: Route.ComponentProps) {
	const { company, open, openCount, closed, history } = loaderData;
	const seen = history.reduce((sum, [, n]) => sum + n, 0);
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
			{seen ? (
				<section className="history" aria-labelledby="history">
					<h2 id="history">Hiring history</h2>
					<p>
						{plural(seen, "internship posting")} seen since {monthName(history[0][0])}. The first
						month includes roles that were already open when we started watching.
					</p>
					<ul>
						{history.map(([month, n]) => (
							<li key={month}>
								<span>{monthName(month)}</span> <strong className="num">{n}</strong>
							</li>
						))}
					</ul>
				</section>
			) : null}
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
