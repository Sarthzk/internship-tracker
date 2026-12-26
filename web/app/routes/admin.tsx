import { Form, useFetcher } from "react-router";
import { adminOverview, requireAdmin, searchListings, setHidden } from "~/.server/admin";
import { getDb } from "~/.server/db";
import type { Route } from "./+types/admin";

export function meta() {
	return [{ title: "Admin | ZeroYOE" }, { name: "robots", content: "noindex" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
	await requireAdmin(request, context.cloudflare.env);
	const db = getDb(context.cloudflare.env.DB);
	const q = new URL(request.url).searchParams.get("q")?.slice(0, 80) ?? "";
	const [overview, found] = await Promise.all([adminOverview(db), searchListings(db, q)]);
	return { ...overview, q, found };
}

export async function action({ request, context }: Route.ActionArgs) {
	await requireAdmin(request, context.cloudflare.env);
	const form = await request.formData();
	const id = String(form.get("id") ?? "");
	if (!id || id.length > 300) return new Response("bad request", { status: 400 });
	await setHidden(getDb(context.cloudflare.env.DB), id, form.get("hidden") === "1");
	return { ok: true };
}

function HideButton({ id, hidden }: { id: string; hidden: boolean }) {
	const f = useFetcher();
	return (
		<f.Form method="post">
			<input type="hidden" name="id" value={id} />
			<input type="hidden" name="hidden" value={hidden ? "0" : "1"} />
			<button type="submit" className="btn btn-sm">
				{hidden ? "Unhide" : "Hide"}
			</button>
		</f.Form>
	);
}

export default function Admin({ loaderData: d }: Route.ComponentProps) {
	return (
		<main className="container page">
			<div className="page-head">
				<h1>Admin</h1>
				<p className="status-line">
					<span>{d.open} open listings</span>
					<span>{d.companies} companies reporting</span>
					<span>{d.users} users</span>
					<span>{d.waiting} on the alerts waitlist</span>
					<span>{d.resumes} with a resume</span>
					<span>
						{d.kits} kits by {d.kitStudents} students
					</span>
					<span>{d.wantPass} asked for the pass</span>
				</p>
			</div>
			<section aria-label="Tracker health">
				<h2>Needs attention ({d.failing.length})</h2>
				{d.failing.length === 0 ? (
					<p className="notice">All companies reporting normally.</p>
				) : (
					<ul className="list">
						{d.failing.map((f) => (
							<li className="listing" key={f.slug}>
								<div className="listing-main">
									<h3 className="listing-title">{f.slug}</h3>
									<p className="notice">
										{f.failures} failures in a row
										{f.zeroSince ? `, low or zero since ${f.zeroSince}` : ""}. Last success{" "}
										{f.lastSuccess ?? "never"}.
									</p>
									{f.error ? <p className="notice">{f.error}</p> : null}
								</div>
							</li>
						))}
					</ul>
				)}
			</section>
			<section aria-label="Recent ingests" style={{ marginTop: "var(--space-lg)" }}>
				<h2>Recent ingests</h2>
				<ul className="list">
					{d.log.map((l) => (
						<li className="listing" key={l.at}>
							<span className="posted">{l.at}</span>
							<span>
								{l.total} total, {l.new} new, {l.changed} changed, {l.removed} removed
							</span>
						</li>
					))}
				</ul>
			</section>
			<section aria-label="Listings" style={{ marginTop: "var(--space-lg)" }}>
				<h2>Listings</h2>
				<Form method="get" className="searchrow" role="search">
					<label className="visually-hidden" htmlFor="aq">
						Search listings
					</label>
					<input
						id="aq"
						className="field"
						name="q"
						defaultValue={d.q}
						placeholder="Company or title"
					/>
					<button type="submit" className="btn">
						Search
					</button>
				</Form>
				<ul className="list">
					{d.found.map((l) => (
						<li className="listing" key={l.id}>
							<div className="listing-main">
								<span className="listing-company">{l.company}</span>
								<h3 className="listing-title">{l.title}</h3>
								<span className="notice">
									{l.hidden ? "Hidden from the public site" : l.status}
								</span>
							</div>
							<div className="listing-side">
								<HideButton id={l.id} hidden={l.hidden} />
							</div>
						</li>
					))}
				</ul>
			</section>
		</main>
	);
}
