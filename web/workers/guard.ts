/** Cheap checks that run before any page code. They fail open: a broken limiter must not stop visitors. */
const MAX_FORM_BYTES = 64 * 1024;
const MAX_INGEST_BYTES = 6 * 1024 * 1024;
// Scanners probing for WordPress, dotfiles and backups. We have no such paths.
const PROBE =
	/(^|\/)\.(?!well-known\/)|\.(php|aspx?|jsp|cgi|env|sql|bak|ya?ml|ini|log|zip|gz)$|\/wp-/i;

const plain = (status: number, text: string, headers?: HeadersInit) =>
	new Response(text, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** One key per visitor. IPv6 users own a whole /64, so count that, not the single address. */
export function clientKey(request: Request): string {
	const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
	if (!ip.includes(":")) return ip;
	const [head, tail] = ip.split("::");
	const left = head ? head.split(":") : [];
	const right = tail ? tail.split(":") : [];
	const zeros = ip.includes("::")
		? Array(Math.max(0, 8 - left.length - right.length)).fill("0")
		: [];
	return `${[...left, ...zeros, ...right].slice(0, 4).join(":")}::/64`;
}

export async function overLimit(limiter: RateLimit | undefined, key: string): Promise<boolean> {
	try {
		return limiter ? !(await limiter.limit({ key })).success : false;
	} catch {
		return false;
	}
}

export const tooMany = () =>
	plain(429, "Too many requests. Please try again in a minute.", { "Retry-After": "60" });

/** A response if the request must stop here, otherwise null. */
export async function guard(
	request: Request,
	env: { WRITES?: RateLimit },
): Promise<Response | null> {
	const url = new URL(request.url);
	if (PROBE.test(url.pathname)) return plain(404, "Not found");
	if (request.method === "GET" || request.method === "HEAD") return null;

	const ingest = url.pathname === "/api/ingest"; // signed by the tracker, not sent by a browser
	const origin = request.headers.get("origin");
	if (!ingest && origin && origin !== url.origin) return plain(403, "Cross-site request refused");
	if (request.body) {
		const size = Number(request.headers.get("content-length") ?? Number.NaN);
		if (!(size <= (ingest ? MAX_INGEST_BYTES : MAX_FORM_BYTES)))
			return plain(413, "Request too large");
	}
	if (await overLimit(env.WRITES, `${clientKey(request)}:${url.pathname}`)) return tooMany();
	return null;
}
