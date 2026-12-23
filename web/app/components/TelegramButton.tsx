import { useEffect, useState } from "react";
import { readTelegramResult, telegramLoginUrl } from "~/lib/telegram-login";

const STARTED = "tg-login-started";

type Props = {
	action: "sign-in" | "link";
	botId: string;
	/** The page this button is on: Telegram sends the visitor back here. */
	returnTo: string;
	/** Where to go once it worked. */
	next: string;
};

/** Signs in with Telegram, or adds Telegram to the signed-in account. */
export function TelegramButton({ action, botId, returnTo, next }: Props) {
	const [state, setState] = useState<"idle" | "leaving" | "finishing" | "failed" | "taken">("idle");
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
			const started = sessionStorage.getItem(STARTED) === action;
			sessionStorage.removeItem(STARTED);
			if (result && started) {
				setState("finishing");
				fetch(`/api/auth/${action}/telegram`, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(result),
				})
					.then((res) =>
						res.ok
							? window.location.replace(next)
							: setState(res.status === 409 ? "taken" : "failed"),
					)
					.catch(() => setState("failed"));
			} else {
				setState("failed");
			}
		}
		return () => window.removeEventListener("pageshow", onShow);
	}, [action, next]);
	const busy = state === "leaving" || state === "finishing";
	return (
		<>
			<button
				type="button"
				className="btn btn-primary"
				disabled={busy}
				onClick={() => {
					sessionStorage.setItem(STARTED, action);
					setState("leaving");
					window.location.assign(telegramLoginUrl(botId, window.location.origin, returnTo));
				}}
			>
				<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
					<path d="M21.9 4.3 18.7 19.4c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5L18.1 6.2c.4-.4-.1-.6-.6-.2L6.2 13.1l-4.9-1.5c-1.1-.3-1.1-1 .2-1.6l19-7.3c.9-.3 1.7.2 1.4 1.6Z" />
				</svg>
				{state === "leaving"
					? "Opening Telegram…"
					: state === "finishing"
						? action === "link"
							? "Connecting…"
							: "Signing you in…"
						: action === "link"
							? "Connect Telegram"
							: "Continue with Telegram"}
			</button>
			{state === "failed" || state === "taken" ? (
				<p className="notice" role="alert" style={{ color: "var(--color-error)" }}>
					{state === "taken"
						? "That Telegram account already belongs to another ZeroYOE account."
						: "Telegram did not finish. Please try again."}
				</p>
			) : null}
			<p className="notice">
				Telegram shares your name, username and photo with us, never your phone number.
			</p>
		</>
	);
}
