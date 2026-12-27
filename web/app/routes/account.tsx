import { eq } from "drizzle-orm";
import { useRef, useState } from "react";
import { Form, redirect, useFetcher } from "react-router";
import { aiReady } from "~/.server/ai";
import { alertsOn, DAILY_LIMIT, hasTelegram } from "~/.server/alerts";
import { providers as enabledProviders, getUser, telegramBotId } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { canEmail, emailOn } from "~/.server/digest";
import { getResume, RESUME_MAX } from "~/.server/kit";
import { getProfile } from "~/.server/personal";
import { passFeatures, passMode } from "~/.server/plan";
import { account } from "~/.server/schema";
import { listWatches } from "~/.server/watch";
import { ConnectAccounts, PROVIDER_NAMES } from "~/components/ConnectAccounts";
import { Picks } from "~/components/Picks";
import { ResumeCard } from "~/components/ResumeCard";
import { WatchCard } from "~/components/WatchCard";
import { authClient } from "~/lib/auth-client";
import { CITY_NAMES, canonicalCity } from "~/lib/cities";
import { CATEGORY_LABEL } from "~/lib/filters";
import { CATEGORIES } from "~/lib/listing";
import { alertSummary, PROFILE_PARTS, profileParts } from "~/lib/profile";
import type { Route } from "./+types/account";

export function meta() {
	return [{ title: "Your account | ZeroYOE" }, { name: "robots", content: "noindex" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = await getUser(request, context.cloudflare.env);
	if (!user) throw redirect("/login?next=/account");
	const env = context.cloudflare.env;
	const db = getDb(env.DB);
	// All at once: one after another, each read was a wait of its own.
	const [rows, profile, telegram, alerts, resume, email, watches, pass] = await Promise.all([
		db.select({ providerId: account.providerId }).from(account).where(eq(account.userId, user.id)),
		getProfile(db, user.id),
		hasTelegram(db, user.id),
		alertsOn(db, user.id),
		aiReady(env) ? getResume(db, user.id) : null,
		env.RESEND_API_KEY ? emailOn(db, user.id) : null,
		listWatches(db, user.id),
		passFeatures(env, db, user),
	]);
	const bot = env.TELEGRAM_LOGIN_BOT_USERNAME;
	return {
		user,
		providers: [...new Set(rows.map((r) => r.providerId))],
		profile,
		telegram,
		alertsOn: alerts,
		dailyLimit: DAILY_LIMIT,
		// Once the pass is on, alerts are part of it.
		alertsPaused: passMode(env) === "on" && !pass,
		watch:
			pass || watches.length
				? {
						companies: watches,
						active: pass,
						reachable: telegram && alerts,
						botUrl: bot ? `https://t.me/${bot.replace(/^@/, "")}` : null,
					}
				: null,
		resume: aiReady(env) ? { text: resume?.text ?? "", max: RESUME_MAX } : null,
		// null hides the daily email until it can actually be sent.
		email: env.RESEND_API_KEY ? { can: canEmail(user), on: Boolean(email) } : null,
		on: enabledProviders(env),
		botId: telegramBotId(context.cloudflare.env),
		linkError: new URL(request.url).searchParams.get("error"),
		saved: new URL(request.url).searchParams.has("saved"),
	};
}

const YEARS = [2024, 2025, 2026, 2027, 2028, 2029, 2030, 2031];
const DEGREES = ["B.Tech/B.E.", "M.Tech/M.E.", "MCA", "BCA/B.Sc", "MBA", "Other"];

/** A saved value that is not offered stays selectable, so saving does not silently drop it. */
const withSaved = <T,>(options: T[], saved: T[]) => [
	...options,
	...saved.filter((v) => !options.includes(v)),
];

export default function Account({ loaderData }: Route.ComponentProps) {
	const { user, providers, profile, telegram, alertsOn: alerts, email } = loaderData;
	const toggle = useFetcher();
	const mail = useFetcher<{ ok: boolean }>();
	const unknown = profile?.cities.filter((c) => !canonicalCity(c)) ?? [];
	const methods = providers.map((p) => PROVIDER_NAMES[p as keyof typeof PROVIDER_NAMES] ?? p);
	return (
		<main className="container page">
			<div className="account-head">
				<span className="avatar avatar-lg" aria-hidden="true">
					{user.name.trim().charAt(0).toUpperCase() || "?"}
				</span>
				<div>
					<h1>{user.name}</h1>
					<p className="notice">
						{user.email.endsWith(".invalid") ? null : `${user.email}. `}
						Signs in with {methods.join(", ")}.
					</p>
					<p className="notice">
						Profile {profileParts(profile)} of {PROFILE_PARTS} complete
					</p>
				</div>
			</div>
			<div className="account">
				<nav className="account-nav only-wide" aria-label="Account sections">
					<a href="#profile">Profile</a>
					{loaderData.resume ? <a href="#resume">Resume</a> : null}
					<a href="#alerts">Alerts</a>
					{loaderData.watch ? <a href="#watch">Company watch</a> : null}
					<a href="#sign-in">Sign-in methods</a>
					<a href="#data">Your data</a>
				</nav>
				<div className="account-cards">
					<section className="panel" id="profile" aria-labelledby="profile-h">
						<h2 id="profile-h">Profile</h2>
						<p className="notice">Used for the "For you" view. Optional.</p>
						<Form
							method="post"
							action="/api/me"
							className="stack form"
							key={JSON.stringify(profile)}
							preventScrollReset
						>
							<input type="hidden" name="intent" value="profile" />
							<input type="hidden" name="next" value="/account?saved=1" />
							<div className="fields">
								<label>
									Graduation year
									<select className="field" name="gradYear" defaultValue={profile?.gradYear ?? ""}>
										<option value="">Not set</option>
										{withSaved(YEARS, profile?.gradYear ? [profile.gradYear] : []).map((y) => (
											<option key={y} value={y}>
												{y} batch
											</option>
										))}
									</select>
								</label>
								<label>
									Degree
									<select className="field" name="degree" defaultValue={profile?.degree ?? ""}>
										<option value="">Not set</option>
										{withSaved(DEGREES, profile?.degree ? [profile.degree] : []).map((d) => (
											<option key={d}>{d}</option>
										))}
									</select>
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
							</div>
							<Picks
								legend="Preferred cities"
								name="cities"
								options={withSaved(CITY_NAMES, profile?.cities ?? [])}
								label={(v) => v}
								selected={profile?.cities}
							/>
							<Picks
								legend="Role types"
								name="categories"
								options={CATEGORIES}
								label={(v) => CATEGORY_LABEL[v] ?? v}
								selected={profile?.categories}
							/>
							{unknown.length ? (
								<p className="notice" role="alert">
									We don't know {unknown.join(", ")}, so it may match nothing. Untick it and pick a
									city from the list.
								</p>
							) : null}
							<div className="save-row">
								<button type="submit" className="btn btn-primary">
									Save profile
								</button>
								{loaderData.saved ? (
									<p className="notice" role="status">
										Saved
									</p>
								) : null}
							</div>
						</Form>
					</section>

					{loaderData.resume ? (
						<ResumeCard saved={loaderData.resume.text} max={loaderData.resume.max} />
					) : null}

					<section className="panel" id="alerts" aria-labelledby="alerts-h">
						<h2 id="alerts-h">Alerts</h2>
						{telegram && profile ? (
							<toggle.Form method="post" action="/api/me">
								<input type="hidden" name="intent" value="alerts" />
								<input type="hidden" name="on" value={alerts ? "0" : "1"} />
								<button
									type="submit"
									role="switch"
									aria-checked={alerts}
									className="switch"
									disabled={toggle.state !== "idle"}
								>
									Telegram alerts
								</button>
							</toggle.Form>
						) : null}
						<p className="notice">
							{loaderData.alertsPaused
								? "Paused: personal Telegram alerts are part of the pass."
								: !telegram
									? "Connect Telegram under Sign-in methods to get alerts there."
									: !profile
										? "Save your profile above first, then switch alerts on."
										: alertSummary(profile, loaderData.dailyLimit)}
						</p>
						{email?.can && profile ? (
							<mail.Form method="post" action="/api/me">
								<input type="hidden" name="intent" value="email" />
								<input type="hidden" name="on" value={email.on ? "0" : "1"} />
								<button
									type="submit"
									role="switch"
									aria-checked={email.on}
									className="switch"
									disabled={mail.state !== "idle"}
								>
									Daily email
								</button>
							</mail.Form>
						) : null}
						{email ? (
							<p className="notice">
								{!email.can
									? "We have no confirmed email address for this account. Accounts first created with Google or GitHub have one."
									: !profile
										? "Save your profile above first, then switch the daily email on."
										: mail.data && !mail.data.ok
											? "All email places are taken right now."
											: `Each morning at 8, the new roles that fit your profile, sent to ${user.email}.`}
							</p>
						) : null}
					</section>

					{loaderData.watch ? <WatchCard {...loaderData.watch} /> : null}

					<ConnectAccounts
						connected={providers}
						on={loaderData.on}
						botId={loaderData.botId}
						error={loaderData.linkError}
					/>

					<section className="panel" id="data" aria-labelledby="data-h">
						<h2 id="data-h">Your data</h2>
						<p className="notice">Your profile, saved internships and applications.</p>
						<a className="btn" href="/account/export" download="my-zeroyoe-data.json">
							Download my data
						</a>
					</section>

					<DeleteAccount />
				</div>
			</div>
		</main>
	);
}

function DeleteAccount() {
	const dialog = useRef<HTMLDialogElement>(null);
	const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
	const remove = async () => {
		setState("busy");
		const res = await authClient.deleteUser();
		if (res.error) setState("failed");
		else window.location.assign("/");
	};
	return (
		<div className="delete-row">
			<button type="button" className="btn danger" onClick={() => dialog.current?.showModal()}>
				Delete my account
			</button>
			<dialog ref={dialog} className="confirm" aria-labelledby="delete-h">
				<h2 id="delete-h">Delete your account?</h2>
				<p>
					Your profile, saved internships and applications are removed. This cannot be undone. Free
					application kits you have used stay used.
				</p>
				{state === "failed" ? (
					<p className="notice" role="alert" style={{ color: "var(--color-error)" }}>
						That did not work. Sign out, sign in again and retry.
					</p>
				) : null}
				<form method="dialog" className="save-row">
					<button type="submit" className="btn">
						Cancel
					</button>
					<button type="button" className="btn danger" disabled={state === "busy"} onClick={remove}>
						{state === "busy" ? "Deleting…" : "Delete"}
					</button>
				</form>
			</dialog>
		</div>
	);
}
