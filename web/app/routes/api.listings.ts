import { getDb } from "~/.server/db";
import { readListings } from "~/.server/ingest";
import type { Route } from "./+types/api.listings";

/** Open listings and those closed in the last 30 days, as the tracker published them. */
export async function loader({ context }: Route.LoaderArgs) {
	const rows = await readListings(getDb(context.cloudflare.env.DB));
	return Response.json(rows, {
		headers: { "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=300" },
	});
}
