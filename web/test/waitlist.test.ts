import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "~/.server/db";
import { joinWaitlist, waitlistCount, waitlistSchema } from "~/.server/waitlist";
import { makeD1 } from "./helpers/d1";

const ok = { name: "Ananya", college: "NIT", gradYear: "2027", categories: ["swe"], cities: ["Pune"], telegram: "@Ananya_Dev" };

describe("waitlist", () => {
	let ctx: Awaited<ReturnType<typeof makeD1>>;
	beforeAll(async () => {
		ctx = await makeD1();
	});
	afterAll(() => ctx.dispose());

	it("normalises the username and rejects bad input", () => {
		expect(waitlistSchema.parse(ok).telegram).toBe("ananya_dev");
		for (const bad of [{ telegram: "ab" }, { telegram: "has space" }, { gradYear: "1999" }, { categories: ["nonsense"] }, { name: "" }]) {
			expect(waitlistSchema.safeParse({ ...ok, ...bad }).success).toBe(false);
		}
	});

	it("stores once per Telegram username", async () => {
		const db = getDb(ctx.d1);
		const input = waitlistSchema.parse(ok);
		expect(await joinWaitlist(db, input)).toBe("joined");
		expect(await joinWaitlist(db, { ...input, name: "Other" })).toBe("already");
		expect(await waitlistCount(db)).toBe(1);
	});
});
