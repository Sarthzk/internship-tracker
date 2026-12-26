import { useEffect } from "react";
import { useRouteLoaderData } from "react-router";
import type { loader } from "~/root";

/** Preload a link's page before the tap. Not when signed in: those pages are never kept by the browser,
 *  so preloading them would only use up the free daily requests. */
export function usePrefetch(when: "intent" | "render" = "intent") {
	return useRouteLoaderData<typeof loader>("root")?.user ? "none" : when;
}

/** Safari (so every iPhone) ignores `<link rel="prefetch">`, which is how React Router preloads page
 *  data. There we fetch those links ourselves, which fills the same browser cache. */
export function useSafariPrefetch() {
	useEffect(() => {
		if (document.createElement("link").relList.supports("prefetch")) return;
		const done = new WeakSet<Element>();
		const load = () => {
			for (const link of document.querySelectorAll<HTMLLinkElement>(
				'link[rel="prefetch"][as="fetch"]',
			)) {
				if (done.has(link)) continue;
				done.add(link);
				fetch(link.href, { priority: "low" }).catch(() => {}); // the tap fetches it anyway
			}
		};
		load();
		const watch = new MutationObserver(load);
		watch.observe(document.documentElement, { childList: true, subtree: true });
		return () => watch.disconnect();
	}, []);
}
