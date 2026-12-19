import { describe, expect, it } from "vitest";
import { withSecurityHeaders } from "../workers/security";

describe("security headers", () => {
	it("adds CSP, HSTS and friends and keeps the body and status", async () => {
		const out = withSecurityHeaders(new Response("hi", { status: 404, headers: { "x-keep": "1" } }));
		expect(out.status).toBe(404);
		expect(await out.text()).toBe("hi");
		expect(out.headers.get("x-keep")).toBe("1");
		expect(out.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
		expect(out.headers.get("strict-transport-security")).toContain("max-age=");
		expect(out.headers.get("x-content-type-options")).toBe("nosniff");
	});
});
