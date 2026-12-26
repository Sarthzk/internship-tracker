/** Shared cache for pages that look the same to every visitor. It is what keeps a crawler or
 *  a traffic spike away from rendering and from D1. Stored per Cloudflare location, per deployed version
 *  (old HTML points at old script files). */
const FRESH_MS = 60_000;
const STALE_MS = 120_000; // served while a new copy is made; useLive waits this out before showing "N new"
const KEEP_SECONDS = 86_400; // only used if rendering fails
const PAGES =
	/^\/(|_root\.data|(stats|companies|privacy|terms|c\/[a-z0-9-]{1,80}|internships(\/[a-z-]{1,40})?)(\.data)?|api\/listings|sitemap\.xml|robots\.txt)$/;
const LIST_PARAMS = ["q", "category", "city", "term", "posted", "sort", "limit"];

type Store = Pick<Cache, "match" | "put">;
type Deps = {
	store: Store;
	version: string;
	waitUntil: (p: Promise<unknown>) => void;
	render: (request: Request) => Promise<Response>;
	/** True when this visitor has used up their renders. Asked only when a render is needed. */
	limited: () => Promise<boolean>;
	now?: number;
};

/** The address without anything that cannot change the page (utm_*, random cache-busters), in one order. */
export function normalize(url: URL): URL {
	const out = new URL(url.pathname, url.origin);
	const list = url.pathname === "/internships" || url.pathname === "/internships.data";
	const allowed = [
		...(list ? LIST_PARAMS : []),
		...(url.pathname.endsWith(".data") ? ["_routes"] : []),
	];
	for (const name of allowed) {
		for (const value of [...new Set(url.searchParams.getAll(name))].sort().slice(0, 20)) {
			if (value) out.searchParams.append(name, value.slice(0, 80));
		}
	}
	return out;
}

/** The list used to be the home page: old shared links with filters go to its new address. */
export function movedList(url: URL): string | null {
	if (url.pathname !== "/" || !LIST_PARAMS.some((p) => url.searchParams.has(p))) return null;
	return `${url.origin}/internships${url.search}`;
}

/** Signed-in visitors get the shared copy too: nothing personal is rendered into these pages. The one
 *  exception is "For you", which is ordered by the student's own profile. */
export function isShared(request: Request): boolean {
	const url = new URL(request.url);
	const forYou =
		url.searchParams.get("sort") === "match" &&
		request.headers.get("cookie")?.includes("better-auth");
	return (
		(request.method === "GET" || request.method === "HEAD") && PAGES.test(url.pathname) && !forYou
	);
}

/** Page data may be kept by the browser for a minute, so a page preloaded before the tap opens at once.
 *  Vary: Cookie drops that copy the moment someone signs in. */
function toVisitor(stored: Response, state: string, data: boolean): Response {
	const out = new Response(stored.body, stored);
	out.headers.set("Cache-Control", `public, ${data ? "max-age=60" : "max-age=0, must-revalidate"}`);
	if (data) out.headers.append("Vary", "Cookie");
	out.headers.delete("x-stored-at");
	out.headers.set("x-cache", state);
	return out;
}

/** Null means "over the limit and nothing stored". Throws only if rendering failed with nothing stored. */
export async function sharedPage(request: Request, deps: Deps): Promise<Response | null> {
	const { store, render, now = Date.now() } = deps;
	const url = normalize(new URL(request.url));
	const data = url.pathname.endsWith(".data");
	const key = new Request(`${url}${url.search ? "&" : "?"}__v=${deps.version}`);
	const stored = await store.match(key).catch(() => undefined);
	const age = stored ? now - Number(stored.headers.get("x-stored-at")) : Number.POSITIVE_INFINITY;

	const refresh = async (): Promise<Response> => {
		// No visitor headers: nothing personal can end up in a shared copy.
		const res = await render(new Request(url));
		// Just after a deploy the renderer may still be the old version; its HTML needs script files that are gone.
		const by = res.headers.get("x-rendered-by");
		if (by && by !== deps.version) return res;
		if (res.status !== 200 || res.headers.has("set-cookie")) return res;
		const body = await res.arrayBuffer();
		const headers = new Headers(res.headers);
		headers.set("Cache-Control", `public, max-age=${KEEP_SECONDS}`);
		headers.set("x-stored-at", String(now));
		deps.waitUntil(store.put(key, new Response(body, { headers })).catch(() => {}));
		return new Response(body, { headers });
	};

	if (stored && age < FRESH_MS) return toVisitor(stored, "hit", data);
	if (stored && age < STALE_MS) {
		deps.waitUntil(refresh().catch(() => {}));
		return toVisitor(stored, "stale", data);
	}
	if (await deps.limited()) return stored ? toVisitor(stored, "stale", data) : null;
	try {
		const res = await refresh();
		if (stored && res.status >= 500) return toVisitor(stored, "stale-error", data);
		return res.status === 200 ? toVisitor(res, "miss", data) : res;
	} catch (error) {
		if (stored) return toVisitor(stored, "stale-error", data);
		throw error;
	}
}
