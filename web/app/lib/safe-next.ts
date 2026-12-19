/** Where to go after signing in. Only a path on this site: never another host, never a
 *  protocol-relative `//host` or `/\host` link (open-redirect). */
export function safeNext(value: string | null | undefined, fallback = "/"): string {
	if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\"))
		return fallback;
	if ([...value].some((c) => c.charCodeAt(0) < 32)) return fallback;
	return value;
}
