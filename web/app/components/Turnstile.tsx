import { useEffect, useRef } from "react";

type Api = {
	render: (el: HTMLElement, options: Record<string, string>) => string;
	remove: (id: string) => void;
};
const api = () => (window as unknown as { turnstile?: Api }).turnstile;
const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** Cloudflare's "are you human" check. It adds a hidden cf-turnstile-response field to the form around it.
 *  A token works once: give this a new `key` after every submit. */
export function Turnstile({ sitekey }: { sitekey: string }) {
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => {
		let id: string | undefined;
		const show = () => {
			if (box.current)
				id = api()?.render(box.current, {
					sitekey,
					theme: document.documentElement.dataset.theme ?? "auto",
					size: "flexible",
				});
		};
		let script = document.querySelector<HTMLScriptElement>(`script[src="${SRC}"]`);
		if (api()) show();
		else {
			if (!script) {
				script = document.createElement("script");
				script.src = SRC;
				document.head.appendChild(script);
			}
			script.addEventListener("load", show);
		}
		return () => {
			script?.removeEventListener("load", show);
			if (id) api()?.remove(id);
		};
	}, [sitekey]);
	return <div ref={box} style={{ minHeight: 65 }} />;
}
