import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Plain Node tests. D1 is a real local database through Miniflare; nothing touches the network.
export default defineConfig({
	resolve: { alias: { "~": fileURLToPath(new URL("./app", import.meta.url)) } },
	test: {
		include: ["app/**/*.test.ts", "workers/**/*.test.ts", "test/**/*.test.ts"],
		testTimeout: 20_000,
	},
});
