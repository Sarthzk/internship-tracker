import { describe, expect, it } from "vitest";
import type { Listing } from "./listing";
import { canMatch, match } from "./match";

const role = (over: Partial<Listing> = {}) =>
	({
		category: "swe",
		cities: ["Pune"],
		is_remote: false,
		batches: [],
		degrees: [],
		...over,
	}) as unknown as Listing;
const me = { gradYear: 2027, degree: "B.Tech/B.E.", cities: ["Pune"], categories: ["swe"] };
const nobody = { gradYear: null, degree: "Other", cities: [], categories: [] };

describe("match", () => {
	it("adds up what fits and says why", () => {
		expect(match(role({ batches: [2027], degrees: ["UG"] }), me)).toEqual({
			score: 9,
			why: ["Your role type", "Your city", "Your batch", "Your degree"],
		});
	});

	it("drops a role for other batches or degrees, not one that names none", () => {
		expect(match(role(), me).score).toBe(6);
		expect(match(role({ batches: [2028] }), me).score).toBe(1);
		expect(match(role({ degrees: ["MBA"] }), me).score).toBe(3);
	});

	it("counts remote only for someone who wants remote", () => {
		const remote = role({ cities: ["Remote"], is_remote: true });
		expect(match(remote, me).why).toEqual(["Your role type"]);
		expect(match(remote, { ...me, cities: ["Remote"] }).why).toEqual(["Your role type", "Remote"]);
	});

	it("needs something to match on", () => {
		expect(canMatch(nobody)).toBe(false);
		expect(canMatch({ ...nobody, degree: "MCA" })).toBe(true);
	});
});
