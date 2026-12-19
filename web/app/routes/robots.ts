import type { Route } from "./+types/robots";

export function loader({ request }: Route.LoaderArgs) {
	const origin = new URL(request.url).origin;
	return new Response(
		`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`,
		{
			headers: { "Content-Type": "text/plain", "Cache-Control": "public, max-age=86400" },
		},
	);
}
