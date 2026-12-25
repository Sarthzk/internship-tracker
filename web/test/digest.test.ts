import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "~/.server/db";
import {
	EMAIL_PLACES,
	sendDigest,
	setEmail,
	unsubscribeLink,
	validUnsubscribe,
} from "~/.server/digest";
import { toRow } from "~/.server/ingest";
import { listings } from "~/.server/schema";
import type { Listing } from "~/lib/listing";
import { makeD1 } from "./helpers/d1";

const UNTIL = "2026-12-25T02:30:00.000Z";
const role = (n: number, first_seen: string, over: Partial<Listing> = {}) =>
	({
		id: `x:acme:${n}`,
		company: "Acme <Co>",
		company_slug: "acme",
		title: `Intern ${n}`,
		category: "swe",
		cities: ["Pune"],
		is_remote: false,
		url: `https://example.com/${n}`,
		first_seen,
		date_posted: null,
		batches: [],
		term: "unknown",
		start_year: null,
		duration_months: null,
		status: "open",
		closed_at: null,
		...over,
	}) as Listing;

describe("daily email", () => {
	let ctx: Awaited<ReturnType<typeof makeD1>>;
	let db: ReturnType<typeof getDb>;

	async function addUser(id: string, email: string, verified = 1, cities = '["Pune"]') {
		await ctx.d1.batch([
			ctx.d1
				.prepare(
					"insert into user (id,name,email,email_verified,created_at,updated_at) values (?1,?1,?2,?3,0,0)",
				)
				.bind(id, email, verified),
			ctx.d1
				.prepare("insert into profile (user_id,cities,categories,updated_at) values (?1,?2,'[]',0)")
				.bind(id, cities),
		]);
	}

	beforeAll(async () => {
		ctx = await makeD1();
		db = getDb(ctx.d1);
		for (const l of [
			role(1, "2026-12-24T19:00:00+00:00"),
			role(2, "2026-12-23T19:00:00+00:00"), // older than a day
		])
			await db.insert(listings).values(toRow(l, l.first_seen));
		await addUser("asha", "asha@x.example");
		await addUser("tg", "tg-1@users.telegram.invalid", 0);
		await addUser("unproven", "u@x.example", 0);
		await addUser("elsewhere", "e@x.example", 1, '["Delhi"]');
		await addUser("off", "off@x.example");
		for (const id of ["asha", "tg", "unproven", "elsewhere"]) await setEmail(db, id, true);
	});
	afterAll(() => ctx.dispose());

	const send = async (status: number) => {
		const post = vi.fn(async (..._: Parameters<typeof fetch>) => new Response("{}", { status }));
		vi.spyOn(console, "log").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
		const result = await sendDigest(
			db,
			{ kind: "digest", until: UNTIL },
			{ apiKey: "k", secret: "s" },
			post as typeof fetch,
		);
		vi.restoreAllMocks();
		return { result, post };
	};

	it("sends the day's fitting roles to proven addresses that asked, once per day", async () => {
		const { result, post } = await send(200);
		expect(result).toBe("done");
		const init = post.mock.calls[0]?.[1];
		const emails = JSON.parse(String(init?.body));
		expect(emails.map((e: { to: string[] }) => e.to[0])).toEqual(["asha@x.example"]);
		expect(emails[0].subject).toBe("1 new internship for you");
		expect(emails[0].html).toContain("Acme &lt;Co&gt;");
		expect(emails[0].html).not.toContain("Intern 2");
		expect(emails[0].headers["List-Unsubscribe"]).toContain("/unsubscribe?u=asha&s=");
		expect(new Headers(init?.headers).get("Idempotency-Key")).toBe("digest-2026-12-25");
	});

	it("retries trouble that may pass, not a refusal", async () => {
		expect((await send(503)).result).toBe("retry");
		expect((await send(429)).result).toBe("retry");
		expect((await send(403)).result).toBe("done");
	});

	it("accepts only its own unsubscribe link", async () => {
		const url = new URL(await unsubscribeLink("s", "asha"));
		const signature = url.searchParams.get("s") ?? "";
		expect(await validUnsubscribe("s", "asha", signature)).toBe(true);
		expect(await validUnsubscribe("s", "off", signature)).toBe(false);
		expect(await validUnsubscribe("other", "asha", signature)).toBe(false);
	});

	it("has a fixed number of places", async () => {
		for (let i = 0; i < EMAIL_PLACES; i++) await addUser(`p${i}`, `p${i}@x.example`);
		for (let i = 0; i < EMAIL_PLACES - 4; i++) expect(await setEmail(db, `p${i}`, true)).toBe(true);
		expect(await setEmail(db, "off", true)).toBe(false);
		expect(await setEmail(db, "asha", true)).toBe(true); // already holds one
		expect(await setEmail(db, "asha", false)).toBe(true);
		expect(await setEmail(db, "off", true)).toBe(true);
		expect(await setEmail(db, "nobody", true)).toBe(false);
	});
});
