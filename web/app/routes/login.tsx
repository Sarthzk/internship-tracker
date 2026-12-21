import { useEffect, useRef, useState } from "react";
import { redirect } from "react-router";
import { getUser, providers } from "~/.server/auth";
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
	return { next, on: providers(env), bot: env.TELEGRAM_LOGIN_BOT_USERNAME ?? "" };
}

/** Telegram's own widget script needs eval (our CSP forbids it), so embed its login frame directly and
 *  read the result it posts back. Only messages from oauth.telegram.org's frame are accepted. */
function TelegramButton({ bot, next }: { bot: string; next: string }) {
	const frame = useRef<HTMLIFrameElement>(null);
	// The frame needs our origin, which only the browser knows: render it after mount.
	const [origin, setOrigin] = useState("");
	useEffect(() => setOrigin(window.location.origin), []);
	useEffect(() => {
		const onMessage = async (e: MessageEvent) => {
			if (e.origin !== "https://oauth.telegram.org" || e.source !== frame.current?.contentWindow)
				return;
			let msg: { event?: string; result?: unknown };
			try {
				msg = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
			} catch {
				return;
			}
			if (msg.event === "resize" && frame.current) {
				const r = msg.result as { width?: number; height?: number };
				if (r.width) frame.current.style.width = `${r.width}px`;
				if (r.height) frame.current.style.height = `${r.height}px`;
			}
			if (msg.event === "auth_result" && msg.result) {
				const res = await fetch("/api/auth/sign-in/telegram", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(msg.result),
				});
				if (res.ok) window.location.assign(next);
			}
		};
		window.addEventListener("message", onMessage);
		return () => window.removeEventListener("message", onMessage);
	}, [next]);
	if (!origin) return null;
	const src = `https://oauth.telegram.org/embed/${encodeURIComponent(bot)}?origin=${encodeURIComponent(origin)}&size=large&request_access=write&radius=8`;
	return (
		<iframe
			ref={frame}
			title="Log in with Telegram"
			src={src}
			width="260"
			height="48"
			style={{ border: 0, overflow: "hidden" }}
		/>
	);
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
