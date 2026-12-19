import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getPlatformProxy } from "wrangler";

/** A real local D1 database (wrangler's local runtime) with the project's migrations applied,
 *  in a temp folder per call. No network. */
export async function makeD1() {
	const persist = mkdtempSync(join(tmpdir(), "d1-test-"));
	const proxy = await getPlatformProxy<{ DB: D1Database }>({
		configPath: join(import.meta.dirname, "../../wrangler.jsonc"),
		persist: { path: persist },
	});
	const d1 = proxy.env.DB;
	const dir = join(import.meta.dirname, "../../drizzle");
	for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
		for (const statement of readFileSync(join(dir, file), "utf8").split("--> statement-breakpoint")) {
			if (statement.trim()) await d1.prepare(statement).run();
		}
	}
	return {
		d1,
		dispose: async () => {
			await proxy.dispose();
			rmSync(persist, { recursive: true, force: true });
		},
	};
}
