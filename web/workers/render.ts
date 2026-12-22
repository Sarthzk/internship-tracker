import { clientKey } from "./guard";

/** Signed-in pages and forms are spread over a few renderers; one visitor always gets the same one, which
 *  keeps the sign-in rate limit (held in memory) accurate. */
const PERSONAL_SHARDS = 4;

export function rendererName(request: Request, shared: boolean): string {
	if (shared) return "public";
	let hash = 0;
	for (const c of clientKey(request)) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
	return `personal-${hash % PERSONAL_SHARDS}`;
}

type Renderers = Pick<DurableObjectNamespace, "idFromName" | "get">;

/** Render in the Durable Object. A read is tried once more if the object restarted, e.g. during a deploy. */
export async function render(ns: Renderers, name: string, request: Request): Promise<Response> {
	// Near India, not near whoever happens to ask first (often a crawler in the US).
	const send = () =>
		ns
			.get(ns.idFromName(name), { locationHint: "apac" })
			.fetch(new Request(request, { redirect: "manual" }));
	try {
		return await send();
	} catch (error) {
		const e = error as { retryable?: boolean; overloaded?: boolean };
		if (request.method !== "GET" || !e.retryable || e.overloaded) throw error;
		return send();
	}
}
