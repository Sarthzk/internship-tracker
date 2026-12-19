import { useEffect, useState } from "react";
import { useRevalidator } from "react-router";

const FALLBACK_MS = 5 * 60 * 1000;

/** Live "N new" count from the hub socket, with a quiet fallback: refetch when the tab regains focus
 *  and every 5 minutes. Reconnects with backoff and jitter. Returns the pending count and a refresh. */
export function useLive() {
	const [pending, setPending] = useState(0);
	const { revalidate } = useRevalidator();

	useEffect(() => {
		let ws: WebSocket | null = null;
		let stopped = false;
		let attempt = 0;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const connect = () => {
			const proto = location.protocol === "https:" ? "wss" : "ws";
			ws = new WebSocket(`${proto}://${location.host}/api/live`);
			ws.onopen = () => {
				attempt = 0;
			};
			ws.onmessage = (e) => {
				try {
					const m = JSON.parse(String(e.data));
					if (m.type === "new" && Number.isInteger(m.count)) setPending((n) => n + m.count);
				} catch {
					// ignore malformed frames
				}
			};
			ws.onclose = () => {
				if (stopped) return;
				const delay = Math.min(30_000, 1000 * 2 ** attempt++) * (0.5 + Math.random());
				timer = setTimeout(connect, delay);
			};
		};
		connect();
		const poll = setInterval(() => revalidate(), FALLBACK_MS);
		const onVisible = () => document.visibilityState === "visible" && revalidate();
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			stopped = true;
			clearTimeout(timer);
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
