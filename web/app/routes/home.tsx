import { Check, Minus } from "lucide-react";
import { Link, useFetcher, useRouteLoaderData } from "react-router";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { readPublished } from "~/.server/ingest";
import { wantsPass } from "~/.server/pass";
import { plural, timeAgo } from "~/lib/format";
import { livePages } from "~/lib/pages";
import { SITE_NAME, SITE_URL, TELEGRAM_URL } from "~/lib/site";
import type { Route } from "./+types/home";

const NEWEST = 5;

export function meta(_: Route.MetaArgs) {
	return [
		{ title: `${SITE_NAME}: tech internships in India from official company pages` },
		{
			name: "description",
			content:
				"Tech internships in India from official company career pages, checked every 15 minutes. Free to browse, with tools to help you apply.",
		},
		{ tagName: "link", rel: "canonical", href: `${SITE_URL}/` },
	];
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const env = context.cloudflare.env;
	const db = getDb(env.DB);
	const [{ listings: all, at }, user] = await Promise.all([
		readPublished(db),
		getUser(request, env),
	]);
	const now = Date.now();
	const open = all
		.filter((l) => l.status === "open")
		.sort((a, b) => b.first_seen.localeCompare(a.first_seen) || a.id.localeCompare(b.id));
	// One role per company, so a single company's batch does not fill the list.
	const seen = new Set<string>();
	const newest = open.filter((l) => !seen.has(l.company_slug) && seen.add(l.company_slug));
	return {
		openCount: open.length,
		companyCount: seen.size,
		updated: at ? timeAgo(at, now) : null,
		newest: newest.slice(0, NEWEST).map((l) => ({
			id: l.id,
			company: l.company,
			title: l.title,
			url: l.url,
			place: l.cities.length ? l.cities.slice(0, 2).join(", ") : "India",
			found: timeAgo(l.first_seen, now),
		})),
		browse: livePages(open).sort((a, b) => b.count - a.count),
		asked: user ? await wantsPass(db, user.id) : null,
	};
}

type Data = Route.ComponentProps["loaderData"];

function Hero({ d }: { d: Data }) {
	return (
		<section className="hero">
			<div className="hero-text">
				<h1>Zero years of experience? Start here.</h1>
				<p className="lead">
					Tech internships in India, straight from company career pages, checked every 15 minutes.
				</p>
				<div className="hero-actions">
					<Link className="btn btn-primary btn-lg" to="/internships">
						{d.openCount > 0
							? `Browse ${plural(d.openCount, "open internship")}`
							: "Browse internships"}
					</Link>
					<a className="btn btn-lg" href="#pass">
						See the pass
					</a>
				</div>
			</div>
			{d.newest.length > 0 ? (
				<div className="newest">
					<div className="newest-head">
						<h2>Newest roles</h2>
						{d.updated ? <span>Updated {d.updated}</span> : null}
					</div>
					<ol>
						{d.newest.map((l) => (
							<li key={l.id}>
								<a href={l.url} target="_blank" rel="noopener noreferrer">
									<span className="newest-company">{l.company}</span>
									<span className="newest-title">{l.title}</span>
									<span className="newest-meta">
										<span>{l.place}</span>
										<span>{l.found}</span>
									</span>
									<span className="visually-hidden">, official page, opens in a new tab</span>
								</a>
							</li>
						))}
					</ol>
				</div>
			) : null}
		</section>
	);
}

function Lanes({ pages, open }: { pages: Data["browse"]; open: number }) {
	const roles = pages.filter((p) => p.facet === "category");
	const cities = pages.filter((p) => p.facet === "city");
	if (roles.length === 0) return null;
	return (
		<section className="band lanes" aria-labelledby="lanes">
			<h2 id="lanes">Pick your kind of work</h2>
			<ul className="lanes-roles">
				{roles.map((p) => (
					<li key={p.slug}>
						<Link to={`/internships/${p.slug}`}>
							<span>{p.label}</span>
							<span className="num">{p.count} open</span>
						</Link>
					</li>
				))}
				{roles.length % 2 ? (
					<li>
						<Link to="/internships">
							<span>All internships</span>
							<span className="num">{open} open</span>
						</Link>
					</li>
				) : null}
			</ul>
			{cities.length > 0 ? (
				<ul className="lanes-cities" aria-label="By city">
					{cities.map((p) => (
						<li key={p.slug}>
							<Link className="btn" to={`/internships/${p.slug}`}>
								{p.label} <span className="num">{p.count}</span>
							</Link>
						</li>
					))}
				</ul>
			) : null}
		</section>
	);
}

const FREE = [
	[
		"Apply on the real page",
		"Every role links to the company's own site. You never apply through us.",
	],
	[
		"See what fits first",
		"Add your batch, degree and cities, and the best matches move to the top.",
	],
	["Track every application", "Save a role, mark it applied, and keep notes up to the offer."],
	["Know when companies open", "Company pages show the months they opened internships before."],
] as const;

function Free({ companies }: { companies: number }) {
	return (
		<section className="band split-head" aria-labelledby="free">
			<div>
				<h2 id="free">Finding an internship is free</h2>
				<p className="lead">
					{companies > 0
						? `${plural(companies, "company has", "companies have")} open roles right now. `
						: ""}
					No fee to see a role, now or later.
				</p>
			</div>
			<dl className="rows">
				{FREE.map(([title, line]) => (
					<div key={title}>
						<dt>{title}</dt>
						<dd>{line}</dd>
					</div>
				))}
			</dl>
		</section>
	);
}

/** A made-up resume and role, in the shape a real kit has. */
function KitSample() {
	return (
		<section className="bleed" aria-labelledby="kit">
			<div className="container band kit-pitch">
				<div className="kit-pitch-text">
					<h2 id="kit">Your resume, rewritten for one role</h2>
					<p className="lead">
						Paste the job description. The kit shows what you match, sharpens your own lines and
						drafts your answers. It leaves out numbers and skills your resume doesn't have.
					</p>
					<p>Every student gets two kits free.</p>
					<div className="hero-actions">
						<Link className="btn btn-lg" to="/internships">
							Choose a role to prepare for
						</Link>
					</div>
				</div>
				<figure className="sample">
					<div className="sample-line">
						<p className="sample-label">Your line</p>
						<p className="sample-old">
							Made a website in Python and SQL where 200 students checked their results.
						</p>
						<p className="sample-label">For this role</p>
						<p className="sample-new">
							Built a results portal in Python and SQL, used by 200 students.
						</p>
					</div>
					<ul className="sample-fit">
						<li>
							<Check size={18} aria-hidden="true" /> Python, in your resume
						</li>
						<li>
							<Check size={18} aria-hidden="true" /> SQL, in your resume
						</li>
						<li data-missing>
							<Minus size={18} aria-hidden="true" /> Docker, not in your resume
						</li>
					</ul>
					<figcaption>Sample from a made-up resume and a backend role.</figcaption>
				</figure>
			</div>
		</section>
	);
}

/** true = included, false = not. */
const PLANS: [string, string | null, string | boolean, string | boolean][] = [
	["Every listing, filter and company page", null, true, true],
	["Saved roles and application tracker", null, true, true],
	["Application kits", null, "2 in total", "10 a day"],
	["Form filler", "Chrome on a laptop. You check it and press submit.", false, true],
	["Personal Telegram alerts", null, false, "20 a day"],
	["Company watch", "A message when a company you chose opens a role.", false, "Up to 20"],
	["Interview sheet", "Likely topics for the role you applied to.", false, true],
];

function Cell({ value }: { value: string | boolean }) {
	if (typeof value === "string") return value;
	return value ? (
		<>
			<Check size={18} aria-hidden="true" />
			<span className="visually-hidden">Included</span>
		</>
	) : (
		<>
			<Minus size={18} aria-hidden="true" />
			<span className="visually-hidden">Not included</span>
		</>
	);
}

/** `asked` is null for a signed-out visitor. */
function Interest({ asked }: { asked: boolean | null }) {
	const f = useFetcher<{ ok: boolean }>();
	if (asked === null)
		return (
			<>
				<Link className="btn btn-primary btn-lg" to="/login?next=/%23pass">
					Tell me when it opens
				</Link>
				<p className="notice">You sign in first, so we know who to tell. Nothing to pay now.</p>
			</>
		);
	if (asked || f.data?.ok)
		return (
			<p className="pass-done" role="status">
				<Check size={20} aria-hidden="true" /> You're on the list. We'll tell you when the pass
				opens.
			</p>
		);
	return (
		<f.Form method="post" action="/api/me">
			<input type="hidden" name="intent" value="pass" />
			<button type="submit" className="btn btn-primary btn-lg" disabled={f.state !== "idle"}>
				Tell me when it opens
			</button>
			<p className="notice">Nothing to pay now.</p>
		</f.Form>
	);
}

function Pass({ asked }: { asked: boolean | null }) {
	return (
		<section id="pass" className="band pass" aria-labelledby="pass-title">
			<div className="pass-offer">
				<h2 id="pass-title">ZeroYOE Pass</h2>
				<p className="pass-soon">Coming soon</p>
				<p className="price">
					<span className="price-now">₹99</span> for 30 days
				</p>
				<ul className="pass-terms">
					<li>₹49 for the first 100 students</li>
					<li>₹249 for 120 days, a full hiring season</li>
					<li>Paid once. It never renews by itself.</li>
					<li>Full refund within 7 days if you used 3 kits or fewer</li>
				</ul>
				<Interest asked={asked} />
			</div>
			<table className="plans">
				<caption className="visually-hidden">What is free and what the pass adds</caption>
				<thead>
					<tr>
						<td />
						<th scope="col">Free</th>
						<th scope="col">Pass</th>
					</tr>
				</thead>
				<tbody>
					{PLANS.map(([name, note, free, pass]) => (
						<tr key={name}>
							<th scope="row">
								{name}
								{note ? <span className="notice">{note}</span> : null}
							</th>
							<td>
								<Cell value={free} />
							</td>
							<td>
								<Cell value={pass} />
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</section>
	);
}

export default function Home({ loaderData: d }: Route.ComponentProps) {
	const kit = useRouteLoaderData<{ kit?: boolean }>("root")?.kit;
	return (
		<main className="landing">
			<div className="container">
				<Hero d={d} />
				<Lanes pages={d.browse} open={d.openCount} />
				<Free companies={d.companyCount} />
			</div>
			{kit ? <KitSample /> : null}
			<div className="container">
				<Pass asked={d.asked} />
				<section className="band closing">
					<h2>New roles, posted to Telegram as we find them</h2>
					<a className="btn btn-lg" href={TELEGRAM_URL} rel="noopener noreferrer">
						Join the free channel
					</a>
				</section>
			</div>
		</main>
	);
}
