import { redirect } from "react-router";
import { getUser, providers, telegramBotId } from "~/.server/auth";
import { TelegramButton } from "~/components/TelegramButton";
import { authClient } from "~/lib/auth-client";
import { safeNext } from "~/lib/safe-next";
import type { Route } from "./+types/login";

const GOOGLE =
	"M12.48 10.92v3.28h7.84c-.24 1.84-.85 3.19-1.79 4.13-1.15 1.15-2.93 2.4-6.05 2.4-4.83 0-8.6-3.89-8.6-8.72s3.77-8.72 8.6-8.72c2.6 0 4.51 1.03 5.91 2.35l2.31-2.31C18.75 1.44 16.13 0 12.48 0 5.87 0 .31 5.39.31 12s5.56 12 12.17 12c3.57 0 6.27-1.17 8.37-3.36 2.16-2.16 2.84-5.21 2.84-7.67 0-.76-.05-1.47-.17-2.05H12.48z";
const GITHUB =
	"M12 .3C5.37.3 0 5.67 0 12.3c0 5.3 3.44 9.8 8.2 11.39.6.11.82-.26.82-.58v-2.04c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.3-1.55 3.3-1.23 3.3-1.23.65 1.66.24 2.88.12 3.18.77.84 1.23 1.91 1.23 3.22 0 4.61-2.8 5.63-5.48 5.92.43.37.81 1.1.81 2.22v3.29c0 .32.21.7.83.58C20.57 22.09 24 17.6 24 12.3 24 5.67 18.63.3 12 .3z";

const Mark = ({ d }: { d: string }) => (
	<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
		<path d={d} />
	</svg>
);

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
		<main className="container page">
			<div className="signin">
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
							<Mark d={GOOGLE} />
							Continue with Google
						</button>
					) : null}
					{on.github ? (
						<button
							type="button"
							className="btn"
							onClick={() => authClient.signIn.social({ provider: "github", callbackURL: next })}
						>
							<Mark d={GITHUB} />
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
			</div>
		</main>
	);
}
