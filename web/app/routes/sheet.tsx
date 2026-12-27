import { data, Form, Link, redirect, useNavigation } from "react-router";
import { aiNames, aiProviders, aiReady } from "~/.server/ai";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { agreedTo, getResume, JOB_MAX } from "~/.server/kit";
import { passFeatures, passMode } from "~/.server/plan";
import {
	getSheet,
	makeSheet,
	type SheetError,
	type Sheet as SheetResult,
	sheetRole,
	sheetsLeft,
} from "~/.server/sheet";
import { AiConsent } from "~/components/AiConsent";
import { SITE_NAME } from "~/lib/site";
import type { Route } from "./+types/sheet";

export function meta() {
	return [{ title: `Likely topics | ${SITE_NAME}` }, { name: "robots", content: "noindex" }];
}

async function signedIn(request: Request, env: Env) {
	const id = new URL(request.url).searchParams.get("role") ?? "";
	if (!aiReady(env) || !id || id.length > 300) throw data("Not found", { status: 404 });
	const user = await getUser(request, env);
	if (!user)
		throw redirect(`/login?next=${encodeURIComponent(`/sheet?role=${encodeURIComponent(id)}`)}`);
	return { id, user, db: getDb(env.DB) };
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const env = context.cloudflare.env;
	const { id, user, db } = await signedIn(request, env);
	const [made, role, mine, holder] = await Promise.all([
		getSheet(db, user.id, id),
		sheetRole(db, user.id, id),
		getResume(db, user.id),
		passFeatures(env, db, user),
	]);
	// A finished sheet stays readable. Making one needs the pass, which is unseen until it is on.
	if (!made && !holder && passMode(env) !== "on") throw data("Not found", { status: 404 });
	const about = made ?? role;
	if (!about) throw data("This role is no longer open", { status: 404 });
	const providers = aiProviders(env);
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
		sheet: made?.result ?? null,
		holder,
		hasResume: Boolean(mine),
		consented: providers.every((p) => yes.includes(p.id)),
		left: holder ? await sheetsLeft(db, user.id) : 0,
		jobMax: JOB_MAX,
	};
}

const PROBLEM: Record<SheetError, string> = {
	pass: "Interview sheets are part of the pass.",
	consent: "Tick the box to agree before we can make the sheet.",
	resume: "Add your resume on your account page first.",
	limit: "You have made today's sheets. More open up 24 hours after each one.",
	full: "Today's AI requests are used up for everyone. Please try tomorrow.",
	busy: "The AI service is busy. Please try again in a minute. No sheet was used.",
	failed: "That did not work, and no sheet was used. Please try again.",
};

export async function action({ request, context }: Route.ActionArgs) {
	const env = context.cloudflare.env;
	const { id, user, db } = await signedIn(request, env);
	if (!(await passFeatures(env, db, user))) throw data("Not found", { status: 404 });
	const role = await sheetRole(db, user.id, id);
	if (!role) throw data("This role is no longer open", { status: 404 });
	const form = await request.formData();
	const error = await makeSheet(db, env, user, role, {
		job: String(form.get("job") ?? ""),
		agreed: form.get("agree") === "on" ? String(form.get("ai") ?? "").split(",") : [],
	});
	if (error) return { error: PROBLEM[error] };
	return redirect(`/sheet?role=${encodeURIComponent(id)}`);
}

const PARTS = [
	["topics", "Likely topics"],
	["projects", "Questions on your projects"],
	["revise", "Revise first"],
	["ask", "Questions to ask them"],
] as const;

function Result({ sheet }: { sheet: SheetResult }) {
	return (
		<div className="kit">
			<p className="notice">
				Written by AI as practice. These are guesses: we do not know the questions this company
				asks.
			</p>
			{PARTS.filter(([key]) => sheet[key].length).map(([key, heading]) => (
				<section key={key} aria-labelledby={`${key}-h`}>
					<h2 id={`${key}-h`}>{heading}</h2>
					<ol className="kit-cards">
						{sheet[key].map((i) => (
							<li key={i.text}>
								<p>{i.text}</p>
								<p className="notice">
									{i.why}
									{i.about ? ` From your resume: "${i.about}"` : null}
								</p>
							</li>
						))}
					</ol>
				</section>
			))}
			<p className="no-print">
				<button type="button" className="btn" onClick={() => window.print()}>
					Print
				</button>
			</p>
		</div>
	);
}

export default function Sheet({ loaderData, actionData }: Route.ComponentProps) {
	const { sheet, title, company, url, holder, hasResume, consented, left, jobMax, ai } = loaderData;
	const busy = useNavigation().state === "submitting";
	return (
		<main className="container page narrow">
			<div className="page-head">
				<p className="no-print">
					<Link to="/saved">My internships</Link>
				</p>
				<h1>Likely topics: {title}</h1>
				<p className="notice kit-head">
					{company}.{" "}
					<a href={url} target="_blank" rel="noopener noreferrer">
						Open the official page
					</a>
				</p>
			</div>
			{sheet ? (
				<Result sheet={sheet} />
			) : !holder ? (
				<p className="notice">
					An interview sheet for this role is part of the pass.{" "}
					<Link to="/#pass">See the pass</Link>
				</p>
			) : !hasResume ? (
				<p>
					<Link className="btn btn-primary" to="/account#resume">
						Add your resume first
					</Link>
				</p>
			) : left === 0 ? (
				<p role="status">{PROBLEM.limit}</p>
			) : (
				<Form method="post" className="stack form">
					<label>
						Job description, if you have it (optional)
						<textarea className="box" name="job" rows={8} maxLength={jobMax * 2} />
					</label>
					<p className="notice">
						We send your resume to {ai.names} to write the sheet. A description is used once and not
						kept.
					</p>
					{consented ? null : <AiConsent ai={ai} what="the sheet" />}
					<div className="save-row">
						<button type="submit" className="btn btn-primary" disabled={busy}>
							{busy ? "Preparing…" : "Make my sheet"}
						</button>
						<span className="notice">{left} left today</span>
					</div>
					{actionData?.error ? (
						<p role="alert" style={{ color: "var(--color-error)" }}>
							{actionData.error}
						</p>
					) : null}
				</Form>
			)}
		</main>
	);
}
