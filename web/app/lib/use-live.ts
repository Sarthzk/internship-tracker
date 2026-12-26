import { useEffect, useState } from "react";
import { useRevalidator } from "react-router";

const FALLBACK_MS = 5 * 60 * 1000;
const CONNECT_AFTER_MS = 5000; // visitors who leave at once never open a socket
// Shared pages can be up to 2 min old, server memory and the browser's copy 1 min each, so wait until
// "Show" really shows it.
// The random part keeps thousands of tabs from refetching in the same second.
const SHOW_AFTER_MS = 4 * 60 * 1000;
const SPREAD_MS = 60 * 1000;

/** Live "N new" count from the hub socket. Refetches when the tab regains focus and, only while the socket
 *  is down, every 5 minutes (each refetch uses up the free daily requests). Reconnects with backoff and jitter. Returns the pending count and a refresh. */
export function useLive() {
	const [pending, setPending] = useState(0);
	const { revalidate } = useRevalidator();

	useEffect(() => {
		let ws: WebSocket | null = null;
		let stopped = false;
		let attempt = 0;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let last = Date.now();
		const announce = new Set<ReturnType<typeof setTimeout>>();
		const connect = () => {
			const proto = location.protocol === "https:" ? "wss" : "ws";
			ws = new WebSocket(`${proto}://${location.host}/api/live`);
			ws.onopen = () => {
				attempt = 0;
			};
			ws.onmessage = (e) => {
				try {
					const m = JSON.parse(String(e.data));
					if (m.type !== "new" || !Number.isInteger(m.count)) return;
					const t = setTimeout(
						() => {
							announce.delete(t);
							setPending((n) => n + m.count);
						},
						SHOW_AFTER_MS + Math.random() * SPREAD_MS,
					);
					announce.add(t);
				} catch {
					// ignore malformed frames
				}
			};
			ws.onclose = () => {
				if (stopped) return;
				const delay = Math.min(FALLBACK_MS, 1000 * 2 ** attempt++) * (0.5 + Math.random());
				timer = setTimeout(connect, delay);
			};
		};
		timer = setTimeout(connect, CONNECT_AFTER_MS);
		const onVisible = () => {
			if (document.visibilityState !== "visible" || Date.now() - last < FALLBACK_MS) return;
			last = Date.now();
			revalidate();
		};
		const poll = setInterval(() => {
			if (ws?.readyState !== WebSocket.OPEN) onVisible();
		}, FALLBACK_MS);
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			stopped = true;
			clearTimeout(timer);
			for (const t of announce) clearTimeout(t);
			clearInterval(poll);
			document.removeEventListener("visibilitychange", onVisible);
			ws?.close();
		};
	}, [revalidate]);

	return {
		pending,
		show: async () => {
			setPending(0);
			await revalidate();
		},
	};
}
