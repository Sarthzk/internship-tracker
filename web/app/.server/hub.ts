import { HUB_SHARDS, hubName } from "~/lib/hub-shards";
import type { ListingsHub } from "../../workers/hub";

/** Tell open tabs that new internships arrived. Best effort: ingest must never fail because of it
 *  (no binding in local dev or tests, hub down), and tabs also refetch on focus. */
export function notifyHub(
	env: { LISTINGS_HUB?: DurableObjectNamespace<ListingsHub> },
	ctx: { waitUntil(p: Promise<unknown>): void } | undefined,
	count: number,
): void {
	const ns = env.LISTINGS_HUB;
	if (!count || !ns) return;
	ctx?.waitUntil(
		Promise.allSettled(
			Array.from({ length: HUB_SHARDS }, async (_, i) =>
				ns.get(ns.idFromName(hubName(i))).broadcast(count),
			),
		),
	);
}
