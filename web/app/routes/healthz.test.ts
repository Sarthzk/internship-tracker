import { describe, expect, it } from "vitest";
import { loader } from "./healthz";

describe("healthz", () => {
	it("returns ok without caching", async () => {
		const res = loader();
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true });
		expect(res.headers.get("Cache-Control")).toBe("no-store");
	});
});
