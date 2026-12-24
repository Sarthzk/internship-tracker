import { useState } from "react";
import { authClient } from "~/lib/auth-client";
import { TelegramButton } from "./TelegramButton";

type Provider = "google" | "github" | "telegram";
export const PROVIDER_NAMES: Record<Provider, string> = {
	google: "Google",
	github: "GitHub",
	telegram: "Telegram",
};

/** Every way into this account, with a button for each one not connected yet. */
export function ConnectAccounts({
	connected,
	on,
	botId,
	error,
}: {
	connected: string[];
	on: Record<Provider, boolean>;
	botId: string;
	/** The code Google or GitHub sign-in sent back, if connecting failed. */
	error: string | null;
}) {
	const [failed, setFailed] = useState(error);
	const connect = async (provider: "google" | "github") => {
		setFailed(null);
		const res = await authClient.linkSocial({
			provider,
			callbackURL: "/account",
			errorCallbackURL: "/account",
		});
		if (res.error) setFailed("failed");
	};
	const shown = (Object.keys(PROVIDER_NAMES) as Provider[]).filter(
		(p) => connected.includes(p) || on[p],
	);
	return (
		<section className="panel" id="sign-in" aria-labelledby="ways-in">
			<h2 id="ways-in">Sign-in methods</h2>
			<p className="notice">Any connected method opens this same account.</p>
			<ul className="methods">
				{shown.map((p) => (
					<li key={p}>
						<span>{PROVIDER_NAMES[p]}</span>
						{connected.includes(p) ? (
							<span className="notice">Connected</span>
						) : p === "telegram" ? (
							<div className="method-telegram">
								<TelegramButton action="link" botId={botId} returnTo="/account" next="/account" />
							</div>
						) : (
							<button type="button" className="btn" onClick={() => connect(p)}>
								Connect {PROVIDER_NAMES[p]}
							</button>
						)}
					</li>
				))}
			</ul>
			{failed ? (
				<p className="notice" role="alert" style={{ color: "var(--color-error)" }}>
					{failed === "account_already_linked_to_different_user"
						? "That account already belongs to another ZeroYOE account."
						: "Connecting did not finish. Please try again."}
				</p>
			) : null}
		</section>
	);
}
