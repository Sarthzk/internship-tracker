import { useEffect, useState } from "react";
import { redirect } from "react-router";
import { getUser, providers } from "~/.server/auth";
import { authClient } from "~/lib/auth-client";
import { safeNext } from "~/lib/safe-next";
import { readTelegramResult, telegramLoginUrl } from "~/lib/telegram-login";
import type { Route } from "./+types/login";

export function meta() {
	return [{ title: "Sign in | ZeroYOE" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const env = context.cloudflare.env;
	const next = safeNext(new URL(request.url).searchParams.get("next"), "/account");
	if (await getUser(request, env)) throw redirect(next);
	// The part of a bot token before ":" is the bot's public id; the rest is the secret and stays here.
	return { next, on: providers(env), botId: env.TELEGRAM_LOGIN_BOT_TOKEN?.split(":")[0] ?? "" };
}

const STARTED = "tg-login-started";

function TelegramButton({ botId, next }: { botId: string; next: string }) {
	const [state, setState] = useState<"idle" | "leaving" | "finishing" | "failed">("idle");
	useEffect(() => {
		// Coming back with the browser's Back button restores the page as it was left.
		const onShow = (e: PageTransitionEvent) => e.persisted && setState("idle");
		window.addEventListener("pageshow", onShow);
		const result = readTelegramResult(window.location.hash);
		if (result !== null) {
			// The signed result is a credential: take it out of the address bar and history.
			window.history.replaceState(
				window.history.state,
				"",
				window.location.pathname + window.location.search,
			);
			// Only finish a sign-in this tab started, so a link cannot sign someone into another account.
			const started = sessionStorage.getItem(STARTED);
			sessionStorage.removeItem(STARTED);
			if (result && started) {
				setState("finishing");
				fetch("/api/auth/sign-in/telegram", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(result),
				})
					.then((res) => (res.ok ? window.location.replace(next) : setState("failed")))
					.catch(() => setState("failed"));
			} else {
				setState("failed");
			}
		}
		return () => window.removeEventListener("pageshow", onShow);
	}, [next]);
	const busy = state === "leaving" || state === "finishing";
	return (
		<>
			<button
				type="button"
				className="btn btn-primary"
				disabled={busy}
				onClick={() => {
					sessionStorage.setItem(STARTED, "1");
					setState("leaving");
					window.location.assign(telegramLoginUrl(botId, window.location.origin, next));
				}}
			>
				<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
					<path d="M21.9 4.3 18.7 19.4c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5L18.1 6.2c.4-.4-.1-.6-.6-.2L6.2 13.1l-4.9-1.5c-1.1-.3-1.1-1 .2-1.6l19-7.3c.9-.3 1.7.2 1.4 1.6Z" />
				</svg>
				{state === "leaving"
					? "Opening Telegram…"
					: state === "finishing"
						? "Signing you in…"
						: "Continue with Telegram"}
			</button>
			{state === "failed" ? (
				<p className="notice" role="alert" style={{ color: "var(--color-error)" }}>
					Telegram sign-in did not finish. Please try again.
				</p>
			) : null}
			<p className="notice">
				Telegram shares your name, username and photo with us, never your phone number.
			</p>
		</>
	);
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
				{on.telegram ? <TelegramButton botId={botId} next={next} /> : null}
				{none ? <p className="notice">Sign-in is not switched on for this site yet.</p> : null}
			</div>
		</main>
	);
}
