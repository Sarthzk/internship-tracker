import { index, type RouteConfig, route } from "@react-router/dev/routes";

export default [
	index("routes/home.tsx"),
	route("healthz", "routes/healthz.ts"),
	route("api/ingest", "routes/api.ingest.ts"),
	route("api/listings", "routes/api.listings.ts"),
] satisfies RouteConfig;
