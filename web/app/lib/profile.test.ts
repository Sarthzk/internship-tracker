import { describe, expect, it } from "vitest";
import { alertSummary, profileParts } from "./profile";

const empty = { gradYear: null, college: null, degree: null, cities: [], categories: [] };

describe("profile", () => {
	it("counts filled parts", () => {
		expect(profileParts(null)).toBe(0);
		expect(profileParts(empty)).toBe(0);
		expect(profileParts({ ...empty, gradYear: 2027, cities: ["Pune"] })).toBe(2);
	});

	it("describes what alerts will send", () => {
		expect(alertSummary(empty, 20)).toBe("All roles anywhere in India, up to 20 a day.");
		expect(
			alertSummary({ ...empty, categories: ["swe", "data_ml"], cities: ["Bengaluru"] }, 20),
		).toBe("Software and Data roles in Bengaluru, up to 20 a day.");
		expect(alertSummary({ ...empty, cities: ["Pune", "Remote"] }, 20)).toBe(
			"All roles in Pune or remote, up to 20 a day.",
		);
		expect(alertSummary({ ...empty, cities: ["Remote"] }, 20)).toBe(
			"All roles that are remote, up to 20 a day.",
		);
	});
});
