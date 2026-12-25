import { and, eq } from "drizzle-orm";
import { useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { fromRow } from "~/.server/ingest";
import { getKit, getResume, JOB_MAX, kitsLeft, type MakeError, makeKit } from "~/.server/kit";
import { getProfile } from "~/.server/personal";
import { listings } from "~/.server/schema";
import { match } from "~/lib/match";
import { ROASTIFY_URL, SITE_NAME } from "~/lib/site";
import type { Route } from "./+types/kit";

export function meta() {
	return [{ title: `Prepare application | ${SITE_NAME}` }, { name: "robots", content: "noindex" }];
}

async function signedIn(request: Request, env: Env) {
	const key = env.GROQ_API_KEY;
	const role = new URL(request.url).searchParams.get("role") ?? "";
	if (!key || !role || role.length > 300) throw data("Not found", { status: 404 });
	const user = await getUser(request, env);
	if (!user)
		throw redirect(`/login?next=${encodeURIComponent(`/kit?role=${encodeURIComponent(role)}`)}`);
	return { key, role, user, db: getDb(env.DB) };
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
	return {
		title: about.title,
		company: about.company,
		url: about.url,
		kit: made?.result ?? null,
		eligibility,
		hasResume: Boolean(mine),
		consented: Boolean(mine?.consentAt),
		left: await kitsLeft(db, user),
		jobMax: JOB_MAX,
	};
}

const PROBLEM: Record<MakeError, string> = {
	consent: "Tick the box to agree before we can make the kit.",
	resume: "Add your resume on your account page first.",
	job: "Paste the whole job description: that was too short.",
	limit: "You have used all your kits.",
	full: "Today's kits are used up for everyone. Please try tomorrow.",
	busy: "The AI service is busy. Please try again in a minute. No kit was used.",
	failed: "That did not work, and no kit was used. Please try again.",
};

export async function action({ request, context }: Route.ActionArgs) {
	const { key, role, user, db } = await signedIn(request, context.cloudflare.env);
	const listing = await openRole(db, role);
	if (!listing) throw data("This role is no longer open", { status: 404 });
	const form = await request.formData();
	const error = await makeKit(
		db,
		user,
		listing,
		{ job: String(form.get("job") ?? ""), agreed: form.get("agree") === "on" },
		key,
	);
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

export default function Kit({ loaderData, actionData }: Route.ComponentProps) {
	const { kit, title, company, url, eligibility, hasResume, consented, left, jobMax } = loaderData;
	const busy = useNavigation().state === "submitting";
	const answers = kit
		? (
				[
					[`Why ${company}?`, kit.why_company],
					["Why you?", kit.why_you],
					["Referral message", kit.referral],
				] as const
			).filter(([, text]) => text)
		: [];
	return (
		<main className="container page narrow">
			<div className="page-head">
				<h1>{title}</h1>
				<p className="notice kit-head">
					{company}.{" "}
					<a href={url} target="_blank" rel="noopener noreferrer">
						Open the official page
					</a>
				</p>
			</div>
			{eligibility.length ? <p className="kit-facts">{eligibility.join(" ")}</p> : null}
			{kit ? (
				<div className="stack">
					<p className="notice">
						Written by AI from your resume. Read every line before you use it, and remove anything
						that is not true.
					</p>
					<section className="panel" aria-labelledby="fit-h">
						<h2 id="fit-h">How you fit</h2>
						<ul className="kit-list">
							{kit.fit.map((f) => (
								<li key={f.need}>
									<strong>{f.need}</strong>
									<span className="notice">
										{f.evidence ? `Your resume: ${f.evidence}` : "Not shown in your resume"}
									</span>
								</li>
							))}
						</ul>
					</section>
					{kit.rewrites.length ? (
						<section className="panel" aria-labelledby="lines-h">
							<h2 id="lines-h">Resume lines for this role</h2>
							<ul className="kit-list">
								{kit.rewrites.map((r) => (
									<li key={r.new}>
										<span className="notice">Was: {r.old}</span>
										<span>{r.new}</span>
										<Copy text={r.new} />
									</li>
								))}
							</ul>
						</section>
					) : null}
					{answers.map(([heading, text]) => (
						<section className="panel" key={heading}>
							<h2>{heading}</h2>
							<p>{text}</p>
							<Copy text={text} />
						</section>
					))}
				</div>
			) : !hasResume ? (
				<p>
					<Link className="btn btn-primary" to="/account#resume">
						Add your resume first
					</Link>
				</p>
			) : left === 0 ? (
				<p role="status">You have used all your kits.</p>
			) : (
				<Form method="post" className="stack form">
					<label>
						Job description, copied from the official page
						<textarea className="box" name="job" rows={10} maxLength={jobMax * 2} required />
					</label>
					<p className="notice">We use it once and do not keep it.</p>
					{consented ? null : (
						<label className="tick">
							<input type="checkbox" name="agree" required />
							<span>
								Send my resume text, degree, graduation year and this description to Groq, an AI
								service, to write the kit.
							</span>
						</label>
					)}
					<div className="save-row">
						<button type="submit" className="btn btn-primary" disabled={busy}>
							{busy ? "Preparing…" : "Prepare my application"}
						</button>
						<span className="notice">{left} left</span>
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
