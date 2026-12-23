import { useState } from "react";
import { authClient } from "~/lib/auth-client";
import { TelegramButton } from "./TelegramButton";

type Provider = "google" | "github" | "telegram";
const NAMES: Record<Provider, string> = {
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
	const names = (Object.keys(NAMES) as Provider[]).filter((p) => connected.includes(p));
	return (
		<section className="stack" aria-labelledby="ways-in">
			<h2 id="ways-in">Ways to sign in</h2>
			<p className="notice">
				Connected: {names.map((p) => NAMES[p]).join(", ")}. Any of them opens this same account.
			</p>
			{(["google", "github"] as const).map((p) =>
				on[p] && !connected.includes(p) ? (
					<button key={p} type="button" className="btn" onClick={() => connect(p)}>
						Connect {NAMES[p]}
					</button>
				) : null,
			)}
			{on.telegram && !connected.includes("telegram") ? (
				<TelegramButton action="link" botId={botId} returnTo="/account" next="/account" />
			) : null}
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
