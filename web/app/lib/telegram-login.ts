/** Telegram's full-page sign-in: we send the visitor to Telegram, and it sends them back with the signed
 *  result in the address (`#tgAuthResult=`). No pop-up, so nothing depends on two windows talking. */
export function telegramLoginUrl(botId: string, origin: string, next: string): string {
	const url = new URL("https://oauth.telegram.org/auth");
	url.searchParams.set("bot_id", botId);
	url.searchParams.set("origin", origin);
	url.searchParams.set("request_access", "write");
	url.searchParams.set("return_to", `${origin}/login?next=${encodeURIComponent(next)}`);
	return url.href;
}

/** The signed data, null if the address has no result, false if the visitor declined or it is unreadable.
 *  The server checks the signature; nothing here is trusted. */
export function readTelegramResult(hash: string): Record<string, unknown> | false | null {
	const encoded = /[#&]tgAuthResult=([\w=-]*)$/.exec(hash)?.[1];
	if (encoded === undefined) return null;
	try {
		const binary = atob(encoded.replaceAll("-", "+").replaceAll("_", "/"));
		const data = JSON.parse(
			new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))),
		);
		return data && typeof data === "object" ? data : false;
	} catch {
		return false;
	}
}
