import type { Config } from "@react-router/dev/config";

export default {
	ssr: true,
	// Few routes: ship the list with the page instead of asking the Worker for it while browsing.
	routeDiscovery: { mode: "initial" },
	future: {
		v8_viteEnvironmentApi: true,
	},
} satisfies Config;
