import { and, eq } from "drizzle-orm";
import { Check, Minus } from "lucide-react";
import { useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { aiNames, aiProviders, aiReady } from "~/.server/ai";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { fromRow } from "~/.server/ingest";
import type { Kit as KitResult } from "~/.server/kit";
import {
	agreedTo,
	getKit,
	getResume,
	JOB_MAX,
	kitsLeft,
	type MakeError,
	makeKit,
} from "~/.server/kit";
import { getProfile } from "~/.server/personal";
import { hasPass, passFeatures } from "~/.server/plan";
import { listings } from "~/.server/schema";
import { getSheet } from "~/.server/sheet";
import { AiConsent } from "~/components/AiConsent";
import { match } from "~/lib/match";
import { ROASTIFY_URL, SITE_NAME } from "~/lib/site";
import type { Route } from "./+types/kit";

export function meta() {
	return [{ title: `Prepare application | ${SITE_NAME}` }, { name: "robots", content: "noindex" }];
}

async function signedIn(request: Request, env: Env) {
	const role = new URL(request.url).searchParams.get("role") ?? "";
	if (!aiReady(env) || !role || role.length > 300) throw data("Not found", { status: 404 });
	const user = await getUser(request, env);
	if (!user)
		throw redirect(`/login?next=${encodeURIComponent(`/kit?role=${encodeURIComponent(role)}`)}`);
	return { role, user, db: getDb(env.DB) };
}

async function openRole(db: ReturnType<typeof getDb>, id: string) {
	const [row] = await db
		.select()
		.from(listings)
		.where(and(eq(listings.id, id), eq(listings.status, "open"), eq(listings.hidden, false)));
	return row ? fromRow(row) : null;
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const { role, user, db } = await signedIn(request, context.cloudflare.env);
	const [made, listing, mine, profile] = await Promise.all([
		getKit(db, user.id, role),
		openRole(db, role),
		getResume(db, user.id),
		getProfile(db, user.id),
	]);
	const about = made ?? listing;
	if (!about) throw data("This role is no longer open", { status: 404 });
	// Plain rules, not the AI: only what the posting itself states.
	const eligibility: string[] = [];
	if (listing?.batches.length) eligibility.push(`Batch asked: ${listing.batches.join(", ")}.`);
	if (listing?.degrees?.length) eligibility.push(`Degree asked: ${listing.degrees.join(" or ")}.`);
	const yours = listing && profile ? match(listing, profile).why : [];
	for (const [reason, note] of [
		["Your batch", "Your batch matches."],
		["Your degree", "Your degree matches."],
	] as const)
		if (yours.includes(reason)) eligibility.push(note);
	const providers = aiProviders(context.cloudflare.env);
	const yes = mine ? agreedTo(mine) : [];
	return {
		ai: {
			ids: providers.map((p) => p.id).join(","),
			names: aiNames(providers),
			many: providers.length > 1,
		},
		title: about.title,
		company: about.company,
		url: about.url,
		kit: made?.result ?? null,
		eligibility,
		hasResume: Boolean(mine),
		consented: providers.every((p) => yes.includes(p.id)),
		left: await kitsLeft(db, user),
		onPass: await hasPass(db, user),
		sheet:
			(await passFeatures(context.cloudflare.env, db, user)) || (await getSheet(db, user.id, role))
				? `/sheet?role=${encodeURIComponent(role)}`
				: null,
		jobMax: JOB_MAX,
	};
}

const PROBLEM: Record<MakeError, string> = {
	consent: "Tick the box to agree before we can make the kit.",
	resume: "Add your resume on your account page first.",
	job: "Paste the whole job description: that was too short.",
	limit: "You have used all your kits. The pass will add more: see the home page.",
	full: "Today's kits are used up for everyone. Please try tomorrow.",
	busy: "The AI service is busy. Please try again in a minute. No kit was used.",
	failed: "That did not work, and no kit was used. Please try again.",
};

const PASS_LIMIT = "You have used today's kits. More open up 24 hours after each one.";

export async function action({ request, context }: Route.ActionArgs) {
	const env = context.cloudflare.env;
	const { role, user, db } = await signedIn(request, env);
	const listing = await openRole(db, role);
	if (!listing) throw data("This role is no longer open", { status: 404 });
	const form = await request.formData();
	const error = await makeKit(db, env, user, listing, {
		job: String(form.get("job") ?? ""),
		agreed: form.get("agree") === "on" ? String(form.get("ai") ?? "").split(",") : [],
	});
	if (error === "limit" && (await hasPass(db, user))) return { error: PASS_LIMIT };
	if (error) return { error: PROBLEM[error] };
	return redirect(`/kit?role=${encodeURIComponent(role)}`);
}

function Copy({ text }: { text: string }) {
	const [done, setDone] = useState(false);
	return (
		<button
			type="button"
			className="btn btn-sm"
			onClick={async () => {
				await navigator.clipboard.writeText(text);
				setDone(true);
			}}
		>
			{done ? "Copied" : "Copy"}
		</button>
	);
}

function Result({ kit, company }: { kit: KitResult; company: string }) {
	const shown = kit.fit.filter((f) => f.evidence);
	const missing = kit.fit.filter((f) => !f.evidence);
	const answers = (
		[
			[`Why ${company}?`, kit.why_company],
			["Why you?", kit.why_you],
			["Referral message", kit.referral],
		] as const
	).filter(([, text]) => text);
	return (
		<div className="kit">
			<p className="notice">
				Written by AI from your resume. Read every line before you use it, and remove anything that
				is not true.
			</p>
			<nav className="kit-nav" aria-label="In this kit">
				<a href="#fit">Fit</a>
				{kit.rewrites.length ? <a href="#lines">Resume lines</a> : null}
				{answers.length ? <a href="#answers">Answers</a> : null}
			</nav>

			<section id="fit" aria-labelledby="fit-h">
				<h2 id="fit-h">How you fit</h2>
				<p className="notice">
					Your resume shows {shown.length} of {kit.fit.length} requirements.
					{shown.length ? " Open one to see the line that shows it." : null}
				</p>
				{shown.length ? (
					<>
						<h3>You have</h3>
						<ul className="kit-rows">
							{shown.map((f) => (
								<li key={f.need}>
									<Check size={18} aria-hidden="true" />
									<details>
										<summary>{f.need}</summary>
										<p className="notice">{f.evidence}</p>
									</details>
								</li>
							))}
						</ul>
					</>
				) : null}
				{missing.length ? (
					<>
						<h3>Not in your resume</h3>
						<ul className="kit-rows" data-missing="true">
							{missing.map((f) => (
								<li key={f.need}>
									<Minus size={18} aria-hidden="true" />
									<span>{f.need}</span>
								</li>
							))}
						</ul>
					</>
				) : null}
			</section>

			{kit.rewrites.length ? (
				<section id="lines" aria-labelledby="lines-h">
					<h2 id="lines-h">Resume lines for this role</h2>
					<ol className="kit-cards">
						{kit.rewrites.map((r) => (
							<li key={r.new}>
								<p>{r.new}</p>
								<div className="kit-actions">
									<details>
										<summary>Your current line</summary>
										<p className="notice">{r.old}</p>
									</details>
									<Copy text={r.new} />
								</div>
							</li>
						))}
					</ol>
				</section>
			) : null}

			{answers.length ? (
				<section id="answers" aria-labelledby="answers-h">
					<h2 id="answers-h">Answers</h2>
					<ul className="kit-cards">
						{answers.map(([heading, text]) => (
							<li key={heading}>
								<div className="kit-actions">
									<h3>{heading}</h3>
									<Copy text={text} />
								</div>
								<p>{text}</p>
							</li>
						))}
					</ul>
				</section>
			) : null}
		</div>
	);
}

export default function Kit({ loaderData, actionData }: Route.ComponentProps) {
	const { kit, title, company, url, eligibility, hasResume, consented, left, onPass, jobMax, ai } =
		loaderData;
	const { sheet } = loaderData;
	const busy = useNavigation().state === "submitting";
	return (
		<main className="container page narrow">
			<div className="page-head">
				<h1>{title}</h1>
				<p className="notice kit-head">
					{company}.{" "}
					<a href={url} target="_blank" rel="noopener noreferrer">
						Open the official page
					</a>
					{sheet ? (
						<>
							{" · "}
							<Link to={sheet}>Interview topics</Link>
						</>
					) : null}
				</p>
			</div>
			{eligibility.length ? <p className="kit-facts">{eligibility.join(" ")}</p> : null}
			{kit ? (
				<Result kit={kit} company={company} />
			) : !hasResume ? (
				<p>
					<Link className="btn btn-primary" to="/account#resume">
						Add your resume first
					</Link>
				</p>
			) : left === 0 ? (
				<p role="status">{onPass ? PASS_LIMIT : "You have used all your kits."}</p>
			) : (
				<Form method="post" className="stack form">
					<label>
						Job description, copied from the official page
						<textarea className="box" name="job" rows={10} maxLength={jobMax * 2} required />
					</label>
					<p className="notice">We use it once and do not keep it.</p>
					{consented ? null : <AiConsent ai={ai} what="the kit" />}
					<div className="save-row">
						<button type="submit" className="btn btn-primary" disabled={busy}>
							{busy ? "Preparing…" : "Prepare my application"}
						</button>
						<span className="notice">
							{left} left{onPass ? " today" : ""}
						</span>
					</div>
					{actionData?.error ? (
						<p role="alert" style={{ color: "var(--color-error)" }}>
							{actionData.error}
						</p>
					) : null}
				</Form>
			)}
			<p className="notice aside-note">
				Want the brutal version of your resume first?{" "}
				<a href={ROASTIFY_URL} target="_blank" rel="noopener noreferrer">
					Get it roasted on Roastify
				</a>
				.
			</p>
		</main>
	);
}
