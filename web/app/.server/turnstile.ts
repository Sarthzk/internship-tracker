/** Is this Turnstile token genuine? Any doubt means no. The widget works only on zeroyoe.app and has its
 *  own secret, so a token from another site or widget fails here without a hostname check. */
export async function isHuman(
	secret: string | undefined,
	token: FormDataEntryValue | null,
	ip: string | null,
): Promise<boolean> {
	if (!secret || typeof token !== "string" || !token || token.length > 2048) return false;
	try {
		const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
			method: "POST",
			body: new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) }),
			signal: AbortSignal.timeout(5000),
		});
		return ((await res.json()) as { success?: boolean }).success === true;
	} catch {
		return false;
	}
}
