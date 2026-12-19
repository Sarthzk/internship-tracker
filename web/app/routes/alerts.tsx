import { Form, Link, useNavigation } from "react-router";
import { getDb } from "~/.server/db";
import { joinWaitlist, waitlistSchema } from "~/.server/waitlist";
import { CATEGORY_LABEL } from "~/lib/filters";
import { CATEGORIES } from "~/lib/listing";
import { ALERT_CITIES } from "~/lib/site";
import type { Route } from "./+types/alerts";

export function meta() {
	return [
		{ title: "Personal internship alerts | Internship Tracker" },
		{
			name: "description",
			content:
				"Pick your batch, cities and role types and get a Telegram message when a match opens.",
		},
	];
}

export async function action({ request, context }: Route.ActionArgs) {
	const form = await request.formData();
	if (form.get("website")) return { done: true as const, errors: null }; // honeypot: bots fill it, people never see it
	const parsed = waitlistSchema.safeParse({
		name: form.get("name"),
		college: form.get("college"),
		gradYear: form.get("gradYear"),
		categories: form.getAll("categories"),
		cities: form.getAll("cities"),
		telegram: form.get("telegram"),
	});
	if (!parsed.success) {
		return { done: false as const, errors: parsed.error.issues.map((i) => i.message).slice(0, 3) };
	}
	await joinWaitlist(getDb(context.cloudflare.env.DB), parsed.data);
	return { done: true as const, errors: null };
}

function Picks({
	legend,
	name,
	options,
	label,
}: {
	legend: string;
	name: string;
	options: readonly string[];
	label: (v: string) => string;
}) {
	return (
		<fieldset className="picks">
			<legend>{legend}</legend>
			<div className="pick-row">
				{options.map((o) => (
					<label className="pick" key={o}>
						<input type="checkbox" name={name} value={o} />
						<span>{label(o)}</span>
					</label>
				))}
			</div>
		</fieldset>
	);
}

export default function Alerts({ actionData }: Route.ComponentProps) {
	const busy = useNavigation().state === "submitting";
	return (
		<main className="container page narrow">
			<p>
				<Link to="/">All internships</Link>
			</p>
			<div className="page-head">
				<span className="badge-new" style={{ justifySelf: "start" }}>
					Early access
				</span>
				<h1>Get only the internships that fit you</h1>
				<p className="notice">
					Pick your batch, cities and role types, and get a Telegram message when a match opens.
				</p>
			</div>
			{actionData?.done ? (
				<p className="empty" role="status">
					You're on the early-access waitlist. We'll message you on Telegram as soon as personal
					alerts roll out to your batch.
				</p>
			) : (
				<Form method="post" className="stack form">
					<label>
						Name
						<input
							className="field"
							name="name"
							required
							maxLength={80}
							autoComplete="name"
							placeholder="Ananya Sharma"
						/>
					</label>
					<label>
						College
						<input
							className="field"
							name="college"
							required
							maxLength={120}
							placeholder="NIT Surathkal / IIIT Hyderabad"
						/>
					</label>
					<label>
						Graduation year
						<select className="field" name="gradYear" defaultValue="2027">
							{[2026, 2027, 2028, 2029].map((y) => (
								<option key={y} value={y}>
									{y} batch
								</option>
							))}
						</select>
					</label>
					<Picks
						legend="Preferred categories"
						name="categories"
						options={CATEGORIES.filter((c) => c !== "other")}
						label={(v) => CATEGORY_LABEL[v] ?? v}
					/>
					<Picks legend="Preferred cities" name="cities" options={ALERT_CITIES} label={(v) => v} />
					<label>
						Telegram username
						<input
							className="field"
							name="telegram"
							required
							maxLength={33}
							placeholder="@ananya_dev"
							autoCapitalize="none"
						/>
					</label>
					<div className="visually-hidden" aria-hidden="true">
						<label>
							Website
							<input name="website" tabIndex={-1} autoComplete="off" />
						</label>
					</div>
					{actionData?.errors ? (
						<p className="notice" role="alert" style={{ color: "var(--color-error)" }}>
							{actionData.errors.join(". ")}
						</p>
					) : null}
					<div className="stack">
						<button type="submit" className="btn btn-primary" disabled={busy}>
							Join the waitlist
						</button>
						<p className="notice">
							Free during early access. We only use your details to send these alerts.
						</p>
					</div>
				</Form>
			)}
		</main>
	);
}
