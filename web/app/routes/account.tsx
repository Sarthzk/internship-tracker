import { eq } from "drizzle-orm";
import { Form, redirect } from "react-router";
import { alertsOn, hasTelegram } from "~/.server/alerts";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { getProfile } from "~/.server/personal";
import { account } from "~/.server/schema";
import { authClient } from "~/lib/auth-client";
import { CATEGORY_LABEL } from "~/lib/filters";
import { CATEGORIES } from "~/lib/listing";
import type { Route } from "./+types/account";

export function meta() {
	return [{ title: "Your account | Internship Tracker" }, { name: "robots", content: "noindex" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = await getUser(request, context.cloudflare.env);
	if (!user) throw redirect("/login?next=/account");
	const rows = await getDb(context.cloudflare.env.DB)
		.select({ providerId: account.providerId })
		.from(account)
		.where(eq(account.userId, user.id));
	return {
		user,
		providers: [...new Set(rows.map((r) => r.providerId))],
		profile: await getProfile(getDb(context.cloudflare.env.DB), user.id),
		telegram: await hasTelegram(getDb(context.cloudflare.env.DB), user.id),
		alertsOn: await alertsOn(getDb(context.cloudflare.env.DB), user.id),
	};
}

export default function Account({ loaderData }: Route.ComponentProps) {
	const { user, providers, profile, telegram, alertsOn: on } = loaderData;
	return (
		<main className="container page narrow">
			<div className="page-head">
				<h1>Your account</h1>
				<p className="notice">
					{user.email.endsWith(".invalid") ? "Signed in with Telegram" : user.email}
				</p>
			</div>
			<div className="stack">
				<p>
					Signed in with: <strong>{providers.join(", ") || "none"}</strong>
				</p>
				<Form method="post" action="/api/me" className="stack">
					<input type="hidden" name="intent" value="profile" />
					<h2>Profile</h2>
					<p className="notice">Used for the "For you" view. Optional.</p>
					<label>
						Graduation year
						<input
							className="field"
							name="gradYear"
							type="number"
							min={2020}
							max={2035}
							defaultValue={profile?.gradYear ?? ""}
						/>
					</label>
					<label>
						College
						<input
							className="field"
							name="college"
							maxLength={120}
							defaultValue={profile?.college ?? ""}
						/>
					</label>
					<label>
						Degree
						<input
							className="field"
							name="degree"
							maxLength={80}
							defaultValue={profile?.degree ?? ""}
						/>
					</label>
					<label>
						Preferred cities, comma separated
						<input
							className="field"
							name="cities"
							defaultValue={profile?.cities.join(", ") ?? ""}
							placeholder="Bengaluru, Pune"
						/>
					</label>
					<fieldset>
						<legend>Role types</legend>
						{CATEGORIES.map((c) => (
							<label key={c} style={{ display: "block" }}>
								<input
									type="checkbox"
									name="categories"
									value={c}
									defaultChecked={profile?.categories.includes(c)}
								/>{" "}
								{CATEGORY_LABEL[c]}
							</label>
						))}
					</fieldset>
					<button type="submit" className="btn btn-primary">
						Save profile
					</button>
				</Form>
				{telegram ? (
					<Form method="post" action="/api/me" className="stack">
						<input type="hidden" name="intent" value="alerts" />
						<input type="hidden" name="on" value={on ? "0" : "1"} />
						<h2>Telegram alerts</h2>
						<p className="notice">
							{profile
								? "Get a message when a new internship matches your profile. At most 20 a day."
								: "Save your profile above first, then switch alerts on."}
						</p>
						<button type="submit" className={on ? "btn" : "btn btn-primary"} disabled={!profile}>
							{on ? "Turn alerts off" : "Turn alerts on"}
						</button>
					</Form>
				) : (
					<p className="notice">Sign in with Telegram to get personal alerts there.</p>
				)}
				<button
					type="button"
					className="btn"
					onClick={async () => {
						await authClient.signOut();
						window.location.assign("/");
					}}
				>
					Sign out
				</button>
				<a className="btn" href="/account/export" download="my-internship-tracker-data.json">
					Download my data
				</a>
				<Form
					method="post"
					onSubmit={async (e) => {
						e.preventDefault();
						if (!window.confirm("Delete your account and all saved data? This cannot be undone."))
							return;
						const res = await authClient.deleteUser();
						if (!res.error) window.location.assign("/");
					}}
				>
					<button type="submit" className="btn danger">
						Delete my account
					</button>
				</Form>
			</div>
		</main>
	);
}
