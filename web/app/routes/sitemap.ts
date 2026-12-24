import { getDb } from "~/.server/db";
import { readListings } from "~/.server/ingest";
import type { Route } from "./+types/sitemap";

/** Home plus one page per company that has listings. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const origin = new URL(request.url).origin;
	const slugs = [
		...new Set((await readListings(getDb(context.cloudflare.env.DB))).map((l) => l.company_slug)),
	].sort();
	const urls = [
		origin + "/",
		`${origin}/companies`,
		`${origin}/stats`,
		`${origin}/alerts`,
		...slugs.map((s) => `${origin}/c/${s}`),
	];
	const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
		.map((u) => `<url><loc>${u}</loc></url>`)
		.join("\n")}\n</urlset>\n`;
	return new Response(body, {
		headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=3600" },
	});
}
