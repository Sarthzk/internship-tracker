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

const requestHandler = createRequestHandler(
	() => import("virtual:react-router/server-build"),
	import.meta.env.MODE,
);

export default {
	fetch(request, env, ctx) {
		if (new URL(request.url).pathname === "/api/live") {
			return env.LISTINGS_HUB.get(env.LISTINGS_HUB.idFromName("global")).fetch(request);
		}
		return requestHandler(request, {
			cloudflare: { env, ctx },
		}).then(withSecurityHeaders);
	},
} satisfies ExportedHandler<Env>;
