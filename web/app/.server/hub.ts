/** Tell open tabs that new internships arrived. Best effort: ingest must never fail because of it
 *  (no binding in local dev or tests, hub down), and tabs also refetch on focus. */
export function notifyHub(
	env: { LISTINGS_HUB?: DurableObjectNamespace<import("../../workers/hub").ListingsHub> },
	ctx: { waitUntil(p: Promise<unknown>): void } | undefined,
	count: number,
): void {
	if (!count || !env.LISTINGS_HUB) return;
	const job = (async () => {
		try {
			const ns = env.LISTINGS_HUB as DurableObjectNamespace<
				import("../../workers/hub").ListingsHub
			>;
			await ns.get(ns.idFromName("global")).broadcast(count);
		} catch {
			// ignored on purpose
		}
	})();
	ctx?.waitUntil(job);
}
