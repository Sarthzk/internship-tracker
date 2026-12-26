import { describe, expect, it } from "vitest";
import { unlessOnlySearchChanged } from "./revalidate";

const ask = (from: string, to: string, formMethod?: "GET" | "POST") =>
	unlessOnlySearchChanged({
		currentUrl: new URL(from, "https://x.test"),
		nextUrl: new URL(to, "https://x.test"),
		formMethod,
		defaultShouldRevalidate: true,
	} as Parameters<typeof unlessOnlySearchChanged>[0]);

describe("unlessOnlySearchChanged", () => {
	it("skips the server for filters and search", () => {
		expect(ask("/internships", "/internships?city=Pune")).toBe(false);
		expect(ask("/internships?city=Pune", "/internships?q=data", "GET")).toBe(false);
	});
	it("asks again for another page, a save or a refresh", () => {
		expect(ask("/internships", "/companies")).toBe(true);
		expect(ask("/internships", "/internships?city=Pune", "POST")).toBe(true);
		expect(ask("/internships?city=Pune", "/internships?city=Pune")).toBe(true);
	});
});
