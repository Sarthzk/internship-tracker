import { describe, expect, it } from "vitest";
import type { Listing } from "./listing";
import { livePages, ROLE_PAGES } from "./pages";

const role = (title: string, over: Partial<Listing> = {}) =>
	({
		company_slug: "acme",
		title,
		url: `https://acme.example/${title}`,
		category: "data_ml",
		cities: ["Pune"],
		status: "open",
		...over,
	}) as unknown as Listing;

describe("role and city pages", () => {
	it("has one address per page, safe for a URL", () => {
		const slugs = ROLE_PAGES.map((p) => p.slug);
		expect(new Set(slugs).size).toBe(slugs.length);
		expect(slugs.every((s) => /^[a-z-]+$/.test(s))).toBe(true);
	});

	it("needs three different open roles", () => {
		const two = [role("A"), role("B"), role("B"), role("C", { status: "closed" })];
		expect(livePages(two)).toEqual([]);
		expect(livePages([...two, role("D")]).map((p) => [p.slug, p.count])).toEqual([
			["data-ml", 3],
			["pune", 3],
		]);
	});
});
