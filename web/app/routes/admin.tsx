import { Form, useFetcher } from "react-router";
import { z } from "zod";
import {
	adminOverview,
	passWaiting,
	requireAdmin,
	searchListings,
	setHidden,
} from "~/.server/admin";
import { aiUsage } from "~/.server/ai";
import { getDb } from "~/.server/db";
import { endPass, givePass, passAccounts } from "~/.server/pass";
import type { Route } from "./+types/admin";

export function meta() {
	return [{ title: "Admin | ZeroYOE" }, { name: "robots", content: "noindex" }];
}

const passIntent = z.discriminatedUnion("intent", [
	z.object({
		intent: z.literal("pass-give"),
		userId: z.string().min(1).max(100),
		days: z.coerce.number().int().min(1).max(366),
	}),
	z.object({ intent: z.literal("pass-end"), userId: z.string().min(1).max(100) }),
]);

export async function loader({ request, context }: Route.LoaderArgs) {
	await requireAdmin(request, context.cloudflare.env);
	const db = getDb(context.cloudflare.env.DB);
	const q = new URL(request.url).searchParams.get("q")?.slice(0, 80) ?? "";
	const a = new URL(request.url).searchParams.get("a")?.slice(0, 80) ?? "";
	const [overview, found, accounts, wanting, ai] = await Promise.all([
		adminOverview(db),
		searchListings(db, q),
		passAccounts(db, a),
		passWaiting(db),
		aiUsage(db, context.cloudflare.env),
	]);
	const now = Date.now();
	return {
		...overview,
		q,
		found,
		a,
		wanting,
		ai,
		accounts: accounts.map(({ endsAt, ...u }) => ({
			...u,
			until: endsAt && endsAt.getTime() > now ? endsAt.toISOString().slice(0, 10) : null,
		})),
	};
}

export async function action({ request, context }: Route.ActionArgs) {
	await requireAdmin(request, context.cloudflare.env);
	const form = await request.formData();
	if (String(form.get("intent") ?? "").startsWith("pass-")) {
		const parsed = passIntent.safeParse(Object.fromEntries(form));
		if (!parsed.success) return new Response("bad request", { status: 400 });
		const db = getDb(context.cloudflare.env.DB);
		if (parsed.data.intent === "pass-give")
			await givePass(db, parsed.data.userId, parsed.data.days);
		else await endPass(db, parsed.data.userId);
		return { ok: true };
	}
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

function PassButtons({ userId, until, paid }: { userId: string; until: boolean; paid: boolean }) {
	const f = useFetcher();
	if (until && paid) return null;
	return (
		<f.Form method="post" className="save-row">
			<input type="hidden" name="userId" value={userId} />
			<input
				className="field"
				type="number"
				name="days"
				min={1}
				max={366}
				defaultValue={30}
				aria-label="Days"
				style={{ width: "6rem" }}
			/>
			<button type="submit" className="btn btn-sm" name="intent" value="pass-give">
				Give pass
			</button>
			{until ? (
				<button type="submit" className="btn btn-sm" name="intent" value="pass-end">
					End pass
				</button>
			) : null}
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
					{d.ai.map((p) => (
						<span key={p.name}>
							{p.name}: {p.used} of {p.cap} AI requests today
						</span>
					))}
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
			<section aria-label="Waiting for the pass" style={{ marginTop: "var(--space-lg)" }}>
				<h2>Waiting for the pass ({d.wantPass})</h2>
				{d.wanting.length === 0 ? (
					<p className="notice">Nobody has asked yet.</p>
				) : (
					<ul className="list">
						{d.wanting.map((u) => (
							<li className="listing" key={u.id}>
								<div className="listing-main">
									<h3 className="listing-title">{u.name}</h3>
									<span className="notice">
										{u.reach}. Asked {u.date}
									</span>
								</div>
							</li>
						))}
					</ul>
				)}
			</section>
			<section aria-label="Passes" style={{ marginTop: "var(--space-lg)" }}>
				<h2>Passes</h2>
				<Form method="get" className="searchrow" role="search">
					<label className="visually-hidden" htmlFor="aa">
						Search accounts
					</label>
					<input
						id="aa"
						className="field"
						name="a"
						defaultValue={d.a}
						placeholder="Name or email"
					/>
					<button type="submit" className="btn">
						Search
					</button>
				</Form>
				{d.accounts.length === 0 ? (
					<p className="notice">{d.a ? "No account matches." : "Nobody has a pass."}</p>
				) : (
					<ul className="list">
						{d.accounts.map((u) => (
							<li className="listing" key={u.id}>
								<div className="listing-main">
									<h3 className="listing-title">{u.name}</h3>
									<span className="notice">
										{u.email}.{" "}
										{u.until
											? `${u.source === "gift" ? "Gift" : "Paid"} pass until ${u.until}`
											: "No pass"}
									</span>
								</div>
								<div className="listing-side">
									<PassButtons userId={u.id} until={Boolean(u.until)} paid={u.source !== "gift"} />
								</div>
							</li>
						))}
					</ul>
				)}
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
