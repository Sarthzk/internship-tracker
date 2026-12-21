import { createRequestHandler } from "react-router";

export { ListingsHub } from "./hub";

import { withSecurityHeaders } from "./security";

declare module "react-router" {
	export interface AppLoadContext {
		cloudflare: {
			env: Env;
			ctx: ExecutionContext;
		};
	}
}

// One address for sign-in cookies: the old workers.dev host and www go to the apex.
// /api/* is left alone so a signed ingest sent to the old URL still works (a redirect would drop the POST).
const CANONICAL = "zeroyoe.app";
const REDIRECT_HOSTS = new Set([
	"www.zeroyoe.app",
	"internship-tracker-web.mohitesarthak74.workers.dev",
]);

const requestHandler = createRequestHandler(
	() => import("virtual:react-router/server-build"),
	import.meta.env.MODE,
);

export default {
	fetch(request, env, ctx) {
		const url = new URL(request.url);
		if (REDIRECT_HOSTS.has(url.hostname) && !url.pathname.startsWith("/api/")) {
			return Response.redirect(`https://${CANONICAL}${url.pathname}${url.search}`, 301);
		}
		if (url.pathname === "/api/live") {
			return env.LISTINGS_HUB.get(env.LISTINGS_HUB.idFromName("global")).fetch(request);
		}
		return requestHandler(request, {
			cloudflare: { env, ctx },
		}).then(withSecurityHeaders);
	},
} satisfies ExportedHandler<Env>;
