import { eq } from "drizzle-orm";
import { Form, redirect } from "react-router";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { account } from "~/.server/schema";
import { authClient } from "~/lib/auth-client";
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
	return { user, providers: [...new Set(rows.map((r) => r.providerId))] };
}

export default function Account({ loaderData }: Route.ComponentProps) {
	const { user, providers } = loaderData;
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
