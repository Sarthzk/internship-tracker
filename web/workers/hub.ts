import { DurableObject } from "cloudflare:workers";

/** One global room. Open tabs connect here and get a short message when ingest finds new internships.
 *  Uses the WebSocket Hibernation API: the object sleeps (and costs nothing) between messages. */
export class ListingsHub extends DurableObject {
	async fetch(request: Request): Promise<Response> {
		if (request.headers.get("Upgrade") !== "websocket")
			return new Response("expected websocket", { status: 426 });
		const pair = new WebSocketPair();
		this.ctx.acceptWebSocket(pair[1]);
		return new Response(null, { status: 101, webSocket: pair[0] });
	}

	/** Called by the ingest route. Only a count and a time are sent: clients refetch the list themselves. */
	broadcast(count: number): number {
		const message = JSON.stringify({ type: "new", count, at: Date.now() });
		let sent = 0;
		for (const ws of this.ctx.getWebSockets()) {
			try {
				ws.send(message);
				sent++;
			} catch {
				// A socket that closed between listing and sending is dropped by the runtime.
			}
		}
		return sent;
	}

	// Clients never send anything we act on; answer pings so idle connections stay healthy.
	webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
		if (message === "ping") ws.send("pong");
	}

	webSocketClose(ws: WebSocket, code: number) {
		ws.close(code === 1005 ? 1000 : code);
	}
}
