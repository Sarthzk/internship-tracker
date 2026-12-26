import { getDb } from "~/.server/db";
import { readListings } from "~/.server/ingest";
import { livePages } from "~/lib/pages";
import type { Route } from "./+types/sitemap";

/** Home, the role and city pages, and one page per company that has listings. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const origin = new URL(request.url).origin;
	const all = await readListings(getDb(context.cloudflare.env.DB));
	const slugs = [...new Set(all.map((l) => l.company_slug))].sort();
	const urls = [
		origin + "/",
		`${origin}/internships`,
		`${origin}/companies`,
		`${origin}/stats`,
		`${origin}/alerts`,
		...livePages(all).map((p) => `${origin}/internships/${p.slug}`),
		...slugs.map((s) => `${origin}/c/${s}`),
	];
	const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
		.map((u) => `<url><loc>${u}</loc></url>`)
		.join("\n")}\n</urlset>\n`;
	return new Response(body, {
		headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=3600" },
	});
}
