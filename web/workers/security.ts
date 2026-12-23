/** Security headers for every HTML response. React Router's SSR output contains inline bootstrap scripts,
 *  so script-src keeps 'unsafe-inline' (a nonce is the upgrade path); everything else is locked down.
 *  challenges.cloudflare.com is allowed only for Turnstile. Telegram sign-in is a full-page redirect because
 *  Cross-Origin-Opener-Policy cuts off its pop-up. */
export const SECURITY_HEADERS: Record<string, string> = {
	"Content-Security-Policy": [
		"default-src 'self'",
		"script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://challenges.cloudflare.com",
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self' data: https:",
		"font-src 'self'",
		"connect-src 'self' https://cloudflareinsights.com wss://zeroyoe.app ws://localhost:* ws://127.0.0.1:*",
		"frame-src https://challenges.cloudflare.com",
		"frame-ancestors 'none'",
		"base-uri 'self'",
		"form-action 'self'",
		"object-src 'none'",
	].join("; "),
	"Strict-Transport-Security": "max-age=31536000; includeSubDomains",
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "strict-origin-when-cross-origin",
	"Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
	"Cross-Origin-Opener-Policy": "same-origin",
};

export function withSecurityHeaders(response: Response): Response {
	// A websocket upgrade response is immutable and needs no headers.
	if (response.status === 101) return response;
	const out = new Response(response.body, response);
	for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
	out.headers.delete("x-rendered-by"); // internal, see page-cache.ts
	return out;
}
