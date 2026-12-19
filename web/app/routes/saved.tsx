import { redirect, useFetcher } from "react-router";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { listApplications, listBookmarks } from "~/.server/personal";
import { APPLICATION_STATUSES } from "~/.server/schema";
import type { Route } from "./+types/saved";

export function meta() {
	return [{ title: "My internships | Internship Tracker" }, { name: "robots", content: "noindex" }];
}

const LABEL: Record<string, string> = {
	saved: "Saved",
	applied: "Applied",
	oa: "Online assessment",
	interview: "Interview",
	offer: "Offer",
	rejected: "Rejected",
};

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = await getUser(request, context.cloudflare.env);
	if (!user) throw redirect("/login?next=/saved");
	const db = getDb(context.cloudflare.env.DB);
	const [bookmarks, applications] = await Promise.all([
		listBookmarks(db, user.id),
		listApplications(db, user.id),
	]);
	const tracked = new Set(applications.map((a) => a.listingId));
	return {
		bookmarks: bookmarks
			.filter((b) => !tracked.has(b.listingId))
			.map((b) => ({ listingId: b.listingId, company: b.company, title: b.title, url: b.url })),
		applications: applications.map((a) => ({
			id: a.id,
			company: a.company,
			title: a.title,
			url: a.url,
			status: a.status,
			notes: a.notes,
		})),
		statuses: [...APPLICATION_STATUSES],
	};
}

function Post({
	fields,
	children,
	className,
}: {
	fields: Record<string, string>;
	children: React.ReactNode;
	className?: string;
}) {
	const f = useFetcher();
	return (
		<f.Form method="post" action="/api/me" className={className}>
			{Object.entries(fields).map(([k, v]) => (
				<input key={k} type="hidden" name={k} value={v} />
			))}
			{children}
		</f.Form>
	);
}

export default function Saved({ loaderData }: Route.ComponentProps) {
	const { bookmarks, applications, statuses } = loaderData;
	return (
		<main className="container page">
			<div className="page-head">
				<h1>My internships</h1>
				<p className="status-line">
					<span>{applications.length} tracked</span>
					<span>{bookmarks.length} saved</span>
				</p>
			</div>
			{applications.length + bookmarks.length === 0 ? (
				<div className="empty">
					<h2>Nothing saved yet</h2>
					<p>Use Save on any internship to keep it here, then track where you applied.</p>
					<a className="btn btn-primary" href="/">
						Browse internships
					</a>
				</div>
			) : null}
			{bookmarks.length ? (
				<section aria-label="Saved">
					<h2>Saved</h2>
					<ul className="list">
						{bookmarks.map((b) => (
							<li className="listing" key={b.listingId}>
								<div className="listing-main">
									<span className="listing-company">{b.company}</span>
									<h3 className="listing-title">
										<a href={b.url} target="_blank" rel="noopener noreferrer">
											{b.title}
										</a>
									</h3>
								</div>
								<div className="listing-side">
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
					</ul>
				</section>
			) : null}
			{applications.length ? (
				<section aria-label="Tracked applications" style={{ marginTop: "var(--space-lg)" }}>
					<h2>Applications</h2>
					<ul className="list">
						{applications.map((a) => (
							<li className="listing" key={a.id}>
								<div className="listing-main">
									<span className="listing-company">{a.company}</span>
									<h3 className="listing-title">
										<a href={a.url} target="_blank" rel="noopener noreferrer">
											{a.title}
										</a>
									</h3>
									<Post fields={{ intent: "update", id: a.id }} className="searchrow">
										<label className="visually-hidden" htmlFor={`n-${a.id}`}>
											Notes for {a.title}
										</label>
										<input
											id={`n-${a.id}`}
											className="field"
											name="notes"
											defaultValue={a.notes}
											maxLength={2000}
											placeholder="Notes (referral, deadline)"
										/>
										<button type="submit" className="btn btn-sm">
											Save notes
										</button>
									</Post>
								</div>
								<div className="listing-side">
									<Post fields={{ intent: "update", id: a.id }}>
										<label className="visually-hidden" htmlFor={`s-${a.id}`}>
											Status for {a.title}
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
				</section>
			) : null}
		</main>
	);
}
