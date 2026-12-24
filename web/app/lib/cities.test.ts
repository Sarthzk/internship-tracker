import { describe, expect, it } from "vitest";
import { canonicalCity } from "./cities";
import { ages } from "./format";

describe("canonicalCity", () => {
	it("maps other spellings and rejects unknown names", () => {
		expect([" bangalore ", "PUNE", "new  delhi", "Banglore"].map(canonicalCity)).toEqual([
			"Bengaluru",
			"Pune",
			"Delhi",
			null,
		]);
	});
});

describe("ages", () => {
	const now = Date.parse("2026-12-24T12:00:00Z");
	const first_seen = "2026-12-24T10:00:00Z";
	it("adds the company's date only when it is over a week older", () => {
		expect(ages({ first_seen, date_posted: "2026-12-20" }, now)).toEqual({
			posted: "Found 2 h ago",
			companyDate: null,
		});
		expect(ages({ first_seen, date_posted: "2026-11-12" }, now).companyDate).toBe("Posted 12 Nov");
	});
});
