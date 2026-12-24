import { describe, expect, it } from "vitest";
import { listCompanies } from "./companies";
import type { Listing } from "./listing";

const L = (company_slug: string, company: string, status: "open" | "closed") =>
	({ company_slug, company, status }) as Listing;

describe("listCompanies", () => {
	it("groups by company, counts only open ones and sorts by name", () => {
		expect(
			listCompanies([L("b", "Beta", "open"), L("a", "acme", "closed"), L("b", "Beta", "open")]),
		).toEqual([
			{ slug: "a", name: "acme", open: 0 },
			{ slug: "b", name: "Beta", open: 2 },
		]);
	});
});
