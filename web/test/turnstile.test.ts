import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "~/.server/db";
import { isHuman } from "~/.server/turnstile";
import { waitlistCount } from "~/.server/waitlist";
import { action } from "~/routes/alerts";
import { makeD1 } from "./helpers/d1";

const answer = (body: unknown) => {
	const f = vi.fn(async (_url: string, _init: RequestInit) => Response.json(body));
	vi.stubGlobal("fetch", f);
	return f;
};
afterEach(() => vi.unstubAllGlobals());

describe("isHuman", () => {
	it("accepts only an explicit success", async () => {
		const f = answer({ success: true });
		expect(await isHuman("s", "tok", "1.2.3.4")).toBe(true);
		expect(String(f.mock.calls[0]?.[1].body)).toBe("secret=s&response=tok&remoteip=1.2.3.4");
		answer({ success: false, "error-codes": ["timeout-or-duplicate"] });
		expect(await isHuman("s", "tok", null)).toBe(false);
		vi.stubGlobal("fetch", async () => {
			throw new Error("down");
		});
		expect(await isHuman("s", "tok", null)).toBe(false);
	});
	it("refuses without a secret or a usable token, and asks nobody", async () => {
		const f = answer({ success: true });
		expect(await isHuman(undefined, "tok", null)).toBe(false);
		for (const bad of [null, "", "x".repeat(2049)]) expect(await isHuman("s", bad, null)).toBe(false);
		expect(f).not.toHaveBeenCalled();
	});
});

describe("waitlist form", () => {
	let ctx: Awaited<ReturnType<typeof makeD1>>;
	beforeAll(async () => {
		ctx = await makeD1();
	});
	afterAll(() => ctx.dispose());
	const submit = (env: object, token?: string) => {
		const body = new URLSearchParams({ name: "Ananya", college: "NIT", gradYear: "2027", telegram: "@ananya_dev" });
		if (token) body.set("cf-turnstile-response", token);
		const request = new Request("https://zeroyoe.app/alerts", { method: "POST", body });
		return action({ request, params: {}, context: { cloudflare: { env: { DB: ctx.d1, ...env } } } } as never);
	};
	it("stores nothing until the check passes", async () => {
		const db = getDb(ctx.d1);
		const env = { TURNSTILE_SITEKEY: "k", TURNSTILE_SECRET: "s" };
		answer({ success: false });
		expect((await submit(env)).done).toBe(false);
		expect((await submit(env, "forged")).done).toBe(false);
		answer({ success: true });
		expect((await submit({ TURNSTILE_SITEKEY: "k" }, "tok")).done).toBe(false); // secret missing: closed
		expect(await waitlistCount(db)).toBe(0);
		expect((await submit(env, "tok")).done).toBe(true);
		expect(await waitlistCount(db)).toBe(1);
	});
});
