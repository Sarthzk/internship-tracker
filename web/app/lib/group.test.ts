import { describe, expect, it } from "vitest";
import { groupPostings } from "./group";

const make = (url: string, over = {}) => ({
	id: url,
	company_slug: "cigna",
	title: "Intern",
	cities: ["Pune", "Delhi"],
	url,
	...over,
});

describe("groupPostings", () => {
	it("merges the same role and keeps every link", () => {
		const [one, ...rest] = groupPostings([
			make("a"),
			make("b", { title: "intern ", cities: ["Delhi", "Pune"] }),
		]);
		expect(rest).toEqual([]);
		expect(one.url).toBe("a");
		expect(one.others).toEqual(["b"]);
		expect(one.ids).toEqual(["a", "b"]);
	});

	it("keeps different cities and companies apart, in order", () => {
		const out = groupPostings([
			make("a"),
			make("b", { cities: ["Pune"] }),
			make("c", { company_slug: "juspay" }),
		]);
		expect(out.map((i) => i.url)).toEqual(["a", "b", "c"]);
	});
});
