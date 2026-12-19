import { describe, expect, it } from "vitest";
import type { Listing } from "./listing";
import { buildStats } from "./stats";

const NOW = Date.parse("2026-12-20T12:00:00Z");
const day = 24 * 3600 * 1000;
const L = (id: string, over: Partial<Listing>): Listing => ({
	id,
	company: "A",
	company_slug: "a",
	title: "t",
	category: "swe",
	cities: ["Pune"],
	is_remote: false,
	url: "https://x.test",
	first_seen: new Date(NOW - day).toISOString(),
	date_posted: null,
	batches: [],
	term: "unknown",
	start_year: null,
	duration_months: null,
	status: "open",
	closed_at: null,
	...over,
});

describe("buildStats", () => {
	it("counts open listings by role and city and new ones per week", () => {
		const s = buildStats(
			[
				L("1", {}),
				L("2", { category: "data_ml", cities: ["Pune", "Mumbai"] }),
				L("3", { status: "closed", first_seen: new Date(NOW - 10 * day).toISOString() }),
			],
			NOW,
		);
		expect(s.open).toBe(2);
		expect(s.byCategory).toEqual([
			{ label: "data_ml", value: 1 },
			{ label: "swe", value: 1 },
		]);
		expect(s.byCity[0]).toEqual({ label: "Pune", value: 2 });
		expect(s.perWeek).toHaveLength(8);
		expect(s.perWeek.at(-1)).toEqual({ label: "This week", value: 2 });
		expect(s.perWeek.at(-2)?.value).toBe(1); // the closed one still counts as new that week
	});
});
