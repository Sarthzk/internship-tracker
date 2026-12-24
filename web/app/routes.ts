import { index, type RouteConfig, route } from "@react-router/dev/routes";

export default [
	index("routes/home.tsx"),
	route("c/:slug", "routes/company.tsx"),
	route("companies", "routes/companies.tsx"),
	route("stats", "routes/stats.tsx"),
	route("alerts", "routes/alerts.tsx"),
	route("admin", "routes/admin.tsx"),
	route("saved", "routes/saved.tsx"),
	route("api/me", "routes/api.me.ts"),
	route("login", "routes/login.tsx"),
	route("account", "routes/account.tsx"),
	route("account/export", "routes/account.export.ts"),
	route("privacy", "routes/privacy.tsx"),
	route("terms", "routes/terms.tsx"),
	route("sitemap.xml", "routes/sitemap.ts"),
	route("robots.txt", "routes/robots.ts"),
	route("healthz", "routes/healthz.ts"),
	route("readyz", "routes/readyz.ts"),
	route("api/auth/*", "routes/api.auth.ts"),
	route("api/ingest", "routes/api.ingest.ts"),
	route("api/listings", "routes/api.listings.ts"),
] satisfies RouteConfig;
