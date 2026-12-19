/** Liveness probe for uptime checks and deploy smoke tests. No data, no secrets. */
export function loader() {
	return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
