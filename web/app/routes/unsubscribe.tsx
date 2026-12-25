import { data, Form, Link } from "react-router";
import { getDb } from "~/.server/db";
import { setEmail, validUnsubscribe } from "~/.server/digest";
import { SITE_NAME } from "~/lib/site";
import type { Route } from "./+types/unsubscribe";

export function meta() {
	return [{ title: `Stop the daily email | ${SITE_NAME}` }, { name: "robots", content: "noindex" }];
}

async function check(request: Request, secret: string) {
	const params = new URL(request.url).searchParams;
	const userId = params.get("u") ?? "";
	if (!(await validUnsubscribe(secret, userId, params.get("s") ?? "")))
		throw data("This link is not valid", { status: 400 });
	return userId;
}

/** A visit only asks: mail scanners open links, and must not unsubscribe anyone. */
export async function loader({ request, context }: Route.LoaderArgs) {
	await check(request, context.cloudflare.env.BETTER_AUTH_SECRET);
	return null;
}

/** The button here, or the mail app's own "unsubscribe". No sign-in: the signed link is the proof. */
export async function action({ request, context }: Route.ActionArgs) {
	const userId = await check(request, context.cloudflare.env.BETTER_AUTH_SECRET);
	await setEmail(getDb(context.cloudflare.env.DB), userId, false);
	return { stopped: true };
}

export default function Unsubscribe({ actionData }: Route.ComponentProps) {
	return (
		<main className="container page narrow">
			<div className="page-head">
				<h1>{actionData ? "Daily email stopped" : "Stop the daily email?"}</h1>
			</div>
			{actionData ? (
				<p>
					You can turn it on again on <Link to="/account#alerts">your account page</Link>.
				</p>
			) : (
				<Form method="post">
					<button type="submit" className="btn btn-primary">
						Stop the emails
					</button>
				</Form>
			)}
		</main>
	);
}
