import { eq } from "drizzle-orm";
import { Form, redirect, useFetcher } from "react-router";
import { alertsOn, hasTelegram } from "~/.server/alerts";
import { providers as enabledProviders, getUser, telegramBotId } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { getProfile } from "~/.server/personal";
import { account } from "~/.server/schema";
import { ConnectAccounts } from "~/components/ConnectAccounts";
import { authClient } from "~/lib/auth-client";
import { canonicalCity } from "~/lib/cities";
import { CATEGORY_LABEL } from "~/lib/filters";
import { CATEGORIES } from "~/lib/listing";
import type { Route } from "./+types/account";

export function meta() {
	return [{ title: "Your account | ZeroYOE" }, { name: "robots", content: "noindex" }];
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
		on: enabledProviders(context.cloudflare.env),
		botId: telegramBotId(context.cloudflare.env),
		linkError: new URL(request.url).searchParams.get("error"),
		saved: new URL(request.url).searchParams.has("saved"),
	};
}

export default function Account({ loaderData }: Route.ComponentProps) {
	const { user, providers, profile, telegram, alertsOn: alerts } = loaderData;
	const toggle = useFetcher();
	const unknown = profile?.cities.filter((c) => !canonicalCity(c)) ?? [];
	return (
		<main className="container page narrow">
			<div className="page-head">
				<h1>Your account</h1>
				<p className="notice">
					{user.email.endsWith(".invalid") ? `Signed in as ${user.name}` : user.email}
				</p>
			</div>
			<div className="stack">
				<Form
					method="post"
					action="/api/me"
					className="stack form"
					key={JSON.stringify(profile)}
					preventScrollReset
				>
					<input type="hidden" name="intent" value="profile" />
					<input type="hidden" name="next" value="/account?saved=1" />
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
					<fieldset className="picks">
						<legend>Role types</legend>
						<div className="pick-row">
							{CATEGORIES.map((c) => (
								<label className="pick" key={c}>
									<input
										type="checkbox"
										name="categories"
										value={c}
										defaultChecked={profile?.categories.includes(c)}
									/>
									<span>{CATEGORY_LABEL[c]}</span>
								</label>
							))}
						</div>
					</fieldset>
					<button type="submit" className="btn btn-primary">
						Save profile
					</button>
					{loaderData.saved ? (
						<p className="notice" role="status">
							Profile saved.
						</p>
					) : null}
					{unknown.length ? (
						<p className="notice" role="alert">
							We don't know {unknown.join(", ")}, so it may match nothing. Check the spelling.
						</p>
					) : null}
				</Form>
				{telegram ? (
					<toggle.Form method="post" action="/api/me" className="stack" id="alerts">
						<input type="hidden" name="intent" value="alerts" />
						<input type="hidden" name="on" value={alerts ? "0" : "1"} />
						<h2>Telegram alerts</h2>
						<p className="notice">
							{profile
								? "Get a message when a new internship matches your profile. At most 20 a day."
								: "Save your profile above first, then switch alerts on."}
						</p>
						<button
							type="submit"
							className={alerts ? "btn" : "btn btn-primary"}
							disabled={!profile || toggle.state !== "idle"}
						>
							{alerts ? "Turn alerts off" : "Turn alerts on"}
						</button>
					</toggle.Form>
				) : (
					<p className="notice" id="alerts">
						Telegram below to get personal alerts there.
					</p>
				)}
				<ConnectAccounts
					connected={providers}
					on={loaderData.on}
					botId={loaderData.botId}
					error={loaderData.linkError}
				/>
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
				<a className="btn" href="/account/export" download="my-zeroyoe-data.json">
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
