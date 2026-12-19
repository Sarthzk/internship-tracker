import { useEffect, useRef } from "react";
import { redirect } from "react-router";
import { getUser, providers } from "~/.server/auth";
import { authClient } from "~/lib/auth-client";
import { safeNext } from "~/lib/safe-next";
import type { Route } from "./+types/login";

export function meta() {
	return [{ title: "Sign in | Internship Tracker" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const env = context.cloudflare.env;
	const next = safeNext(new URL(request.url).searchParams.get("next"), "/account");
	if (await getUser(request, env)) throw redirect(next);
	return { next, on: providers(env), bot: env.TELEGRAM_LOGIN_BOT_USERNAME ?? "" };
}

function TelegramButton({ bot, next }: { bot: string; next: string }) {
	const host = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const w = window as unknown as { onTelegramAuth?: (u: Record<string, unknown>) => void };
		w.onTelegramAuth = async (u) => {
			const res = await fetch("/api/auth/sign-in/telegram", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(u),
			});
			if (res.ok) window.location.assign(next);
		};
		const s = document.createElement("script");
		s.src = "https://telegram.org/js/telegram-widget.js?22";
		s.async = true;
		s.setAttribute("data-telegram-login", bot);
		s.setAttribute("data-size", "large");
		s.setAttribute("data-radius", "8");
		s.setAttribute("data-onauth", "onTelegramAuth(user)");
		s.setAttribute("data-request-access", "write");
		host.current?.appendChild(s);
		return () => {
			s.remove();
			w.onTelegramAuth = undefined;
		};
	}, [bot, next]);
	return <div ref={host} />;
}

export default function Login({ loaderData }: Route.ComponentProps) {
	const { next, on, bot } = loaderData;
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
				{on.telegram ? <TelegramButton bot={bot} next={next} /> : null}
				{none ? <p className="notice">Sign-in is not switched on for this site yet.</p> : null}
			</div>
		</main>
	);
}
