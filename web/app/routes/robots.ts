import type { Route } from "./+types/robots";

export function loader({ request }: Route.LoaderArgs) {
	const origin = new URL(request.url).origin;
	return new Response(
		`User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /*?\n\nSitemap: ${origin}/sitemap.xml\n`,
		{
			headers: { "Content-Type": "text/plain", "Cache-Control": "public, max-age=86400" },
		},
	);
}
