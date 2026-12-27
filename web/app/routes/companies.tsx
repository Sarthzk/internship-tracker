import { useState } from "react";
import { Link } from "react-router";
import { getDb } from "~/.server/db";
import { readListings } from "~/.server/ingest";
import { WatchButton } from "~/components/WatchButton";
import { listCompanies } from "~/lib/companies";
import { SITE_NAME } from "~/lib/site";
import type { Route } from "./+types/companies";

export function meta() {
	return [
		{ title: `Companies hiring interns in India | ${SITE_NAME}` },
		{
			name: "description",
			content: "Every company with a recent internship in India, and how many are open now.",
		},
	];
}

export async function loader({ context }: Route.LoaderArgs) {
	return { companies: listCompanies(await readListings(getDb(context.cloudflare.env.DB))) };
}

export default function Companies({ loaderData }: Route.ComponentProps) {
	const [q, setQ] = useState("");
	const shown = loaderData.companies.filter((c) =>
		c.name.toLowerCase().includes(q.trim().toLowerCase()),
	);
	const hiring = loaderData.companies.filter((c) => c.open > 0).length;
	return (
		<main className="container page">
			<div className="page-head">
				<h1>Companies</h1>
				<p className="status-line">
					<span>
						<strong className="num">{hiring}</strong> with open internships
					</span>
				</p>
			</div>
			<div className="toolbar">
				<label className="visually-hidden" htmlFor="company-search">
					Search companies
				</label>
				<input
					id="company-search"
					className="field"
					type="search"
					placeholder="Search companies"
					autoComplete="off"
					value={q}
					onChange={(e) => setQ(e.target.value)}
				/>
			</div>
			{shown.length ? (
				<ul className="companies">
					{shown.map((c) => (
						<li key={c.slug}>
							<Link to={`/c/${c.slug}`} prefetch="intent">
								<span>{c.name}</span>
								<span className="posted">{c.open ? `${c.open} open` : "none now"}</span>
							</Link>
							<WatchButton slug={c.slug} company={c.name} />
						</li>
					))}
				</ul>
			) : (
				<p className="notice" role="status">
					No company matches that name.
				</p>
			)}
		</main>
	);
}
