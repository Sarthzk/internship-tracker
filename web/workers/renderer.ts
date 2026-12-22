import { DurableObject } from "cloudflare:workers";
import { createRequestHandler } from "react-router";

const requestHandler = createRequestHandler(
	() => import("virtual:react-router/server-build"),
	import.meta.env.MODE,
);

/** Runs the whole React Router app. It is a Durable Object only for its limits: on the free plan a Worker
 *  gets 10 ms of CPU per request, too little to render a page, and a Durable Object gets 30 seconds. It also
 *  stays warm, so code and listings are loaded once. It stores nothing. */
export class Renderer extends DurableObject<Env> {
	async fetch(request: Request): Promise<Response> {
		const res = await requestHandler(request, { cloudflare: { env: this.env, ctx: this.ctx } });
		const out = new Response(res.body, res);
		out.headers.set("x-rendered-by", this.env.VERSION?.id || "dev");
		return out;
	}
}
