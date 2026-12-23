import { redirect } from "react-router";
import { getUser, providers, telegramBotId } from "~/.server/auth";
import { TelegramButton } from "~/components/TelegramButton";
import { authClient } from "~/lib/auth-client";
import { safeNext } from "~/lib/safe-next";
import type { Route } from "./+types/login";

export function meta() {
	return [{ title: "Sign in | ZeroYOE" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const env = context.cloudflare.env;
	const next = safeNext(new URL(request.url).searchParams.get("next"), "/account");
	if (await getUser(request, env)) throw redirect(next);
	return { next, on: providers(env), botId: telegramBotId(env) };
}

export default function Login({ loaderData }: Route.ComponentProps) {
	const { next, on, botId } = loaderData;
	const none = !on.google && !on.github && !on.telegram;
	return (
		<main className="container page narrow">
			<div className="page-head">
				<h1>Sign in</h1>
				<p className="notice">
					Signing in lets you save internships and get alerts. Browsing never needs an account.
				</p>
			</div>
			<div className="stack">
				{on.google ? (
					<button
						type="button"
						className="btn"
						onClick={() => authClient.signIn.social({ provider: "google", callbackURL: next })}
					>
						Continue with Google
					</button>
				) : null}
				{on.github ? (
					<button
						type="button"
						className="btn"
						onClick={() => authClient.signIn.social({ provider: "github", callbackURL: next })}
					>
						Continue with GitHub
					</button>
				) : null}
				{on.telegram ? (
					<TelegramButton
						action="sign-in"
						botId={botId}
						returnTo={`/login?next=${encodeURIComponent(next)}`}
						next={next}
					/>
				) : null}
				{none ? <p className="notice">Sign-in is not switched on for this site yet.</p> : null}
			</div>
		</main>
	);
}
