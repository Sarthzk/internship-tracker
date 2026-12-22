import { createRequestHandler } from "react-router";
import { type AlertJob, consumeAlerts, telegramSender } from "../app/.server/alerts";
import { getDb } from "../app/.server/db";
import { HUB_SHARDS, hubName } from "../app/lib/hub-shards";
import { clientKey, guard, overLimit, tooMany } from "./guard";
import { isShared, sharedPage } from "./page-cache";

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

async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
	const url = new URL(request.url);
	const stopped = await guard(request, env);
	if (stopped) return stopped;
	const limited = () => overLimit(env.READS, clientKey(request));

	if (url.pathname === "/api/live") {
		if (request.headers.get("Upgrade") !== "websocket")
			return new Response("expected websocket", { status: 426 });
		if (request.headers.get("Origin") !== url.origin) return new Response(null, { status: 403 });
		if (await limited()) return tooMany();
		const shard = hubName(Math.floor(Math.random() * HUB_SHARDS));
		return env.LISTINGS_HUB.get(env.LISTINGS_HUB.idFromName(shard)).fetch(request);
	}

	const render = (r: Request) => requestHandler(r, { cloudflare: { env, ctx } });
	if (isShared(request)) {
		const page = await sharedPage(request, {
			store: await caches.open("pages"),
			version: env.VERSION?.id || "dev",
			waitUntil: (p) => ctx.waitUntil(p),
			render,
			limited,
		});
		return page ?? tooMany();
	}
	if (await limited()) return tooMany();
	const res = await render(request);
	const out = new Response(res.body, res);
	out.headers.set("Cache-Control", "private, no-cache"); // may show who is signed in
	return out;
}

export default {
	async fetch(request, env, ctx) {
		const url = new URL(request.url);
		const insecure = url.hostname === CANONICAL && url.protocol === "http:";
		if (insecure || (REDIRECT_HOSTS.has(url.hostname) && !url.pathname.startsWith("/api/"))) {
			return Response.redirect(`https://${CANONICAL}${url.pathname}${url.search}`, 301);
		}
		try {
			return withSecurityHeaders(await handle(request, env, ctx));
		} catch (error) {
			console.error(
				JSON.stringify({ event: "request_failed", path: url.pathname, error: String(error) }),
			);
			return withSecurityHeaders(
				new Response("ZeroYOE is having a problem. Please try again in a minute.", {
					status: 503,
					headers: { "Retry-After": "60", "Cache-Control": "no-store" },
				}),
			);
		}
	},
	async queue(batch, env) {
		const token = env.TELEGRAM_LOGIN_BOT_TOKEN;
		if (!token) throw new Error("TELEGRAM_LOGIN_BOT_TOKEN is not set"); // retried, then dead-lettered
		await consumeAlerts(batch.messages, {
			db: getDb(env.DB),
			queue: env.ALERTS,
			send: telegramSender(token),
		});
	},
} satisfies ExportedHandler<Env, AlertJob>;
