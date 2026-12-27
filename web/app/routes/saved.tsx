import { useEffect, useRef } from "react";
import { Link, redirect, useFetcher, useRouteLoaderData, useSearchParams } from "react-router";
import { aiReady } from "~/.server/ai";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { listApplications, listBookmarks } from "~/.server/personal";
import { passFeatures } from "~/.server/plan";
import { APPLICATION_STATUSES } from "~/.server/schema";
import { sheetIds } from "~/.server/sheet";
import { PrepareLink } from "~/components/ListingCard";
import type { Route } from "./+types/saved";

export function meta() {
	return [{ title: "My internships | ZeroYOE" }, { name: "robots", content: "noindex" }];
}

const LABEL: Record<string, string> = {
	saved: "Saved",
	applied: "Applied",
	oa: "Assessment",
	interview: "Interview",
	offer: "Offer",
	rejected: "Rejected",
};

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = await getUser(request, context.cloudflare.env);
	if (!user) throw redirect("/login?next=/saved");
	const env = context.cloudflare.env;
	const db = getDb(env.DB);
	const [bookmarks, applications, holder, made] = await Promise.all([
		listBookmarks(db, user.id),
		listApplications(db, user.id),
		passFeatures(env, db, user),
		sheetIds(db, user.id),
	]);
	const tracked = new Set(applications.map((a) => a.listingId));
	return {
		bookmarks: bookmarks
			.filter((b) => !tracked.has(b.listingId))
			.map((b) => ({ listingId: b.listingId, company: b.company, title: b.title, url: b.url })),
		applications: applications.map((a) => ({
			id: a.id,
			listingId: a.listingId,
			company: a.company,
			title: a.title,
			url: a.url,
			status: a.status,
			notes: a.notes,
		})),
		statuses: [...APPLICATION_STATUSES],
		// Interview sheets: holders may make one for any role here; a finished one stays linked.
		sheets: aiReady(env) ? { all: holder, made } : { all: false, made: [] },
	};
}

function Post({ fields, children }: { fields: Record<string, string>; children: React.ReactNode }) {
	const f = useFetcher();
	return (
		<f.Form method="post" action="/api/me">
			{Object.entries(fields).map(([k, v]) => (
				<input key={k} type="hidden" name={k} value={v} />
			))}
			{children}
		</f.Form>
	);
}

function SheetLink({ id, title, main }: { id: string; title: string; main?: boolean }) {
	return (
		<Link
			className={main ? "btn btn-sm btn-primary" : "btn btn-sm"}
			to={`/sheet?role=${encodeURIComponent(id)}`}
		>
			Interview topics<span className="visually-hidden"> for {title}</span>
		</Link>
	);
}

/** Saves a moment after typing stops, and at once when the box is left. */
function Notes({ id, title, notes }: { id: string; title: string; notes: string }) {
	const f = useFetcher();
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const sent = useRef(notes);
	const save = (value: string) => {
		clearTimeout(timer.current);
		if (value === sent.current) return;
		sent.current = value;
		f.submit({ intent: "update", id, notes: value }, { method: "post", action: "/api/me" });
	};
	useEffect(() => () => clearTimeout(timer.current), []);
	return (
		<f.Form
			className="notes"
			onSubmit={(e) => {
				e.preventDefault();
				save(new FormData(e.currentTarget).get("notes") as string);
			}}
		>
			<label className="visually-hidden" htmlFor={`n-${id}`}>
				Notes for {title}
			</label>
			<input
				id={`n-${id}`}
				className="field"
				name="notes"
				defaultValue={notes}
				maxLength={2000}
				placeholder="Notes (referral, deadline)"
				onChange={(e) => {
					const { value } = e.target;
					clearTimeout(timer.current);
					timer.current = setTimeout(() => save(value), 800);
				}}
				onBlur={(e) => save(e.target.value)}
			/>
			<span className="posted" role="status">
				{f.state !== "idle" ? "Saving…" : f.data ? "Saved" : ""}
			</span>
		</f.Form>
	);
}

export default function Saved({ loaderData }: Route.ComponentProps) {
	const { bookmarks, applications, statuses, sheets } = loaderData;
	const hasSheet = (id: string) => sheets.all || sheets.made.includes(id);
	const [params] = useSearchParams();
	const kit = useRouteLoaderData<{ kit?: boolean }>("root")?.kit;
	const asked = params.get("stage");
	const stage = statuses.find((s) => s === asked) ?? "saved";
	const count = (s: string) =>
		applications.filter((a) => a.status === s).length + (s === "saved" ? bookmarks.length : 0);
	const marks = stage === "saved" ? bookmarks : [];
	const shown = applications.filter((a) => a.status === stage);
	return (
		<main className="container page">
			<div className="page-head">
				<h1>My internships</h1>
			</div>
			<nav className="stages" aria-label="Stage">
				{statuses.map((s) => (
					<Link
						key={s}
						to={s === "saved" ? "." : `?stage=${s}`}
						preventScrollReset
						aria-current={s === stage}
					>
						{LABEL[s]} <span className="count">{count(s)}</span>
					</Link>
				))}
			</nav>
			{marks.length + shown.length === 0 ? (
				<div className="empty">
					<h2>
						{applications.length + bookmarks.length === 0
							? "Nothing saved yet"
							: `Nothing under ${LABEL[stage]}`}
					</h2>
					<p>Save any internship to keep it here, then track where you applied.</p>
					<Link className="btn btn-primary" to="/internships">
						Browse internships
					</Link>
				</div>
			) : (
				<ul className="list">
					{marks.map((b) => (
						<li className="saved-row" key={b.listingId}>
							<div className="listing-main">
								<span className="listing-company">{b.company}</span>
								<h2 className="listing-title">
									<a href={b.url} target="_blank" rel="noopener noreferrer">
										{b.title}
									</a>
								</h2>
							</div>
							<div className="listing-actions">
								{kit ? <PrepareLink id={b.listingId} title={b.title} /> : null}
								{hasSheet(b.listingId) ? <SheetLink id={b.listingId} title={b.title} /> : null}
								<Post fields={{ intent: "track", listingId: b.listingId }}>
									<button type="submit" className="btn btn-sm btn-primary">
										Track application
									</button>
								</Post>
								<Post fields={{ intent: "bookmark", listingId: b.listingId }}>
									<button type="submit" className="btn btn-sm">
										Remove
									</button>
								</Post>
							</div>
						</li>
					))}
					{shown.map((a) => (
						<li className="saved-row" key={a.id}>
							<div className="listing-main">
								<span className="listing-company">{a.company}</span>
								<h2 className="listing-title">
									<a href={a.url} target="_blank" rel="noopener noreferrer">
										{a.title}
									</a>
								</h2>
								<Notes id={a.id} title={a.title} notes={a.notes} />
							</div>
							<div className="listing-actions">
								{hasSheet(a.listingId) ? (
									<SheetLink
										id={a.listingId}
										title={a.title}
										main={a.status === "oa" || a.status === "interview"}
									/>
								) : null}
								{kit ? <PrepareLink id={a.listingId} title={a.title} /> : null}
								<Post fields={{ intent: "update", id: a.id }}>
									<label className="visually-hidden" htmlFor={`s-${a.id}`}>
										Stage for {a.title}
									</label>
									<select
										id={`s-${a.id}`}
										className="field"
										name="status"
										defaultValue={a.status}
										onChange={(e) => e.currentTarget.form?.requestSubmit()}
									>
										{statuses.map((s) => (
											<option key={s} value={s}>
												{LABEL[s]}
											</option>
										))}
									</select>
								</Post>
								<Post fields={{ intent: "remove", id: a.id }}>
									<button type="submit" className="btn btn-sm">
										Stop tracking
									</button>
								</Post>
							</div>
						</li>
					))}
				</ul>
			)}
		</main>
	);
}
