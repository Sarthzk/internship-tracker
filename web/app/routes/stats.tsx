import { getDb } from "~/.server/db";
import { readListings } from "~/.server/ingest";
import { BarList } from "~/components/BarList";
import { CATEGORY_LABEL } from "~/lib/filters";
import { buildStats } from "~/lib/stats";
import type { Route } from "./+types/stats";

export function meta() {
	return [
		{ title: "Internship market stats | Internship Tracker" },
		{
			name: "description",
			content: "How many tech internships are open in India, by role, city and week.",
		},
	];
}

export function headers() {
	return { "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=900" };
}

export async function loader({ context }: Route.LoaderArgs) {
	return buildStats(await readListings(getDb(context.cloudflare.env.DB)), Date.now());
}

export default function Stats({ loaderData: d }: Route.ComponentProps) {
	return (
		<main className="container page">
			<div className="page-head">
				<h1>The internship market, right now</h1>
				<p className="status-line">
					<span>
						<strong>{d.open}</strong> open
					</span>
					<span>
						<strong>{d.companies}</strong> companies
					</span>
				</p>
			</div>
			<div className="charts">
				<BarList title="New listings per week" bars={d.perWeek} />
				<BarList
					title="Open by role type"
					bars={d.byCategory.map((b) => ({ ...b, label: CATEGORY_LABEL[b.label] ?? b.label }))}
				/>
				<BarList title="Open by city" bars={d.byCity} />
			</div>
		</main>
	);
}
