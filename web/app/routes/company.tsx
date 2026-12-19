import { data, Link } from "react-router";
import { getDb } from "~/.server/db";
import { readListings } from "~/.server/ingest";
import { type Item, ListingCard } from "~/components/ListingCard";
import { isNew } from "~/lib/filters";
import { plural, timeAgo } from "~/lib/format";
import { SITE_NAME } from "~/lib/site";
import type { Route } from "./+types/company";

export function meta({ data }: Route.MetaArgs) {
	if (!data) return [{ title: `Not found | ${SITE_NAME}` }];
	return [
		{ title: `${data.company} internships in India | ${SITE_NAME}` },
		{
			name: "description",
			content: `${plural(data.open.length, "open internship")} at ${data.company} in India, from the official careers page.`,
		},
	];
}

export async function loader({ params, context }: Route.LoaderArgs) {
	const all = (await readListings(getDb(context.cloudflare.env.DB))).filter(
		(l) => l.company_slug === params.slug,
	);
	if (all.length === 0) throw data("Company not found", { status: 404 });
	const now = Date.now();
	const decorate = (l: (typeof all)[number]): Item => ({
		...l,
		isNew: isNew(l, now),
		posted: timeAgo(l.date_posted ?? l.first_seen, now),
	});
	return {
		company: all[0].company,
		open: all.filter((l) => l.status === "open").map(decorate),
		closed: all.filter((l) => l.status === "closed").map(decorate),
	};
}

export default function Company({ loaderData }: Route.ComponentProps) {
	const { company, open, closed } = loaderData;
	return (
		<main className="container page">
			<div className="page-head">
				<p>
					<Link to="/">All internships</Link>
				</p>
				<h1>{company}</h1>
				<p className="status-line">
					<span>
						<strong className="num">{open.length}</strong> open in India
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
