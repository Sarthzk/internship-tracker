import { describe, expect, it, vi } from "vitest";
import { clientKey, guard, overLimit } from "../workers/guard";
import { isShared, movedList, normalize, sharedPage } from "../workers/page-cache";
import { syncMemberHint } from "../workers/member";
import { render, rendererName } from "../workers/render";

const SITE = "https://zeroyoe.app";
const req = (path: string, init?: RequestInit) => new Request(SITE + path, init);
const limiter = (success: boolean) => ({ limit: async () => ({ success }) }) as unknown as RateLimit;

function setup(render: (r: Request) => Promise<Response>, limited = false) {
	const kept = new Map<string, Response>();
	const store = {
		match: async (k: RequestInfo | URL) => kept.get((k as Request).url)?.clone(),
		put: async (k: RequestInfo | URL, v: Response) => void kept.set((k as Request).url, v),
	};
	const jobs: Promise<unknown>[] = [];
	const spy = vi.fn(render);
	const get = async (path: string, now: number, version = "v1") => {
		const res = await sharedPage(req(path), {
			store,
			version,
			now,
			render: spy,
			waitUntil: (p) => void jobs.push(p),
			limited: async () => limited,
		});
		await Promise.all(jobs);
		return res;
	};
	return { get, spy };
}

describe("page cache", () => {
	it("renders once, then serves copies, refreshing in the background when they age", async () => {
		let n = 0;
		const { get, spy } = setup(async () => new Response(`page ${++n}`));
		expect(await (await get("/", 0))?.text()).toBe("page 1");
		expect(await (await get("/?utm_source=x&rand=123", 10_000))?.text()).toBe("page 1");
		expect(spy).toHaveBeenCalledTimes(1);
		expect(await (await get("/", 60_000))?.text()).toBe("page 1"); // stale, refreshed behind it
		expect(await (await get("/", 61_000))?.text()).toBe("page 2");
		expect(await (await get("/", 61_000, "v2"))?.text()).toBe("page 3"); // new deploy, new page
	});

	it("lets the browser keep page data for a minute, but not pages", async () => {
		const { get } = setup(async () => new Response("x"));
		const data = await get("/internships.data", 0);
		expect(data?.headers.get("cache-control")).toBe("public, max-age=60");
		expect(data?.headers.get("vary")).toBe("Cookie");
		const page = await get("/internships", 0);
		expect(page?.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
		expect(page?.headers.get("vary")).toBeNull();
	});

	it("serves the old copy when rendering breaks or the visitor is over the limit", async () => {
		let broken = false;
		const { get } = setup(async () => {
			if (broken) throw new Error("boom");
			return new Response("good");
		});
		await get("/", 0);
		broken = true;
		expect(await (await get("/", 3_600_000))?.text()).toBe("good");
		await expect(get("/stats", 0)).rejects.toThrow("boom");
		expect(await setup(async () => new Response("x"), true).get("/", 0)).toBeNull();
	});

	it("never stores errors or cookies, and never sends visitor headers to the renderer", async () => {
		const { get, spy } = setup(async () => new Response("no", { status: 404 }));
		expect((await get("/c/nope", 0))?.status).toBe(404);
		await get("/c/nope", 1);
		expect(spy).toHaveBeenCalledTimes(2);
		expect([...spy.mock.calls[0][0].headers]).toEqual([]);
		const cookie = setup(async () => new Response("a", { headers: { "set-cookie": "s=1" } }));
		await cookie.get("/", 0);
		await cookie.get("/", 1);
		expect(cookie.spy).toHaveBeenCalledTimes(2);
	});

	it("shares public pages with everyone, never personal pages, For you or writes", () => {
		expect(isShared(req("/"))).toBe(true);
		expect(isShared(req("/c/google.data"))).toBe(true);
		const cookie = "__Secure-better-auth.session_token=abc";
		expect(isShared(req("/", { headers: { cookie } }))).toBe(true);
		expect(isShared(req("/internships.data?sort=match", { headers: { cookie } }))).toBe(false);
		expect(isShared(req("/internships?sort=match"))).toBe(true);
		for (const p of ["/account", "/saved", "/admin", "/login", "/api/auth/get-session"])
			expect(isShared(req(p))).toBe(false);
		expect(isShared(req("/", { method: "POST" }))).toBe(false);
		expect(isShared(req("/", { method: "HEAD" }))).toBe(true);
	});

	it("gives equal pages one address and keeps real filters", () => {
		const n = (p: string) => normalize(new URL(SITE + p)).search;
		expect(n("/internships?city=Pune&category=swe&x=1")).toBe(n("/internships?category=swe&city=Pune"));
		expect(n("/internships?category=swe&city=Pune")).toBe("?category=swe&city=Pune");
		expect(n("/stats?category=swe")).toBe("");
		expect(isShared(req("/internships"))).toBe(true);
		expect(isShared(req("/internships.data"))).toBe(true);
		expect(n("/_root.data?_routes=routes%2Fhome")).toBe("?_routes=routes%2Fhome");
	});

	it("sends old filter links to the list, and leaves campaign links alone", () => {
		const m = (p: string) => movedList(new URL(SITE + p));
		expect(m("/?city=Pune&sort=match")).toBe(`${SITE}/internships?city=Pune&sort=match`);
		expect(m("/?utm_source=telegram")).toBeNull();
		expect(m("/internships?city=Pune")).toBeNull();
	});
});

describe("renderer", () => {
	it("does not keep a page made by another version", async () => {
		let by = "v0";
		const { get, spy } = setup(async () => new Response(by, { headers: { "x-rendered-by": by } }));
		const first = await get("/", 0);
		expect(await first?.text()).toBe("v0");
		by = "v1";
		expect(await (await get("/", 1))?.text()).toBe("v1");
		expect(await (await get("/", 2))?.text()).toBe("v1");
		expect(spy).toHaveBeenCalledTimes(2);
	});

	it("keeps one visitor on one renderer", () => {
		const from = (ip: string) =>
			rendererName(req("/saved", { headers: { "cf-connecting-ip": ip } }), false);
		expect(from("1.2.3.4")).toBe(from("1.2.3.4"));
		const all = Array.from({ length: 50 }, (_, i) => from(`10.0.0.${i}`));
		expect(new Set(all).size).toBe(4);
		expect(rendererName(req("/"), true)).toBe("public");
	});

	it("retries a restarted renderer once for reads only, never when overloaded", async () => {
		const run = async (failure: object, method = "GET") => {
			const fetch = vi.fn(async (r: Request) => new Response(r.redirect));
			fetch.mockRejectedValueOnce(Object.assign(new Error("x"), failure));
			const ns = { idFromName: (n: string) => n, get: () => ({ fetch }) };
			const res = await render(ns as never, "public", req("/", { method })).catch(() => null);
			return [await res?.text(), fetch.mock.calls.length];
		};
		expect(await run({ retryable: true })).toEqual(["manual", 2]);
		expect(await run({ retryable: true }, "POST")).toEqual([undefined, 1]);
		expect(await run({ retryable: true, overloaded: true })).toEqual([undefined, 1]);
	});
});

describe("guard", () => {
	const post = (path: string, headers: Record<string, string>, body = "a=1") =>
		guard(req(path, { method: "POST", body, headers }), {});

	it("stops scanners but not real or well-known paths", async () => {
		for (const p of ["/.git/config", "/.env", "/wp-login.php", "/a/.aws/credentials", "/backup.sql", "/new/wp-includes/a.js", "/x/config.yaml"])
			expect((await guard(req(p), {}))?.status).toBe(404);
		for (const p of ["/", "/c/google", "/stats.data", "/.well-known/security.txt"])
			expect(await guard(req(p), {})).toBeNull();
	});

	it("refuses cross-site, oversized and unsized writes", async () => {
		const ok = { origin: SITE, "content-length": "3" };
		expect(await post("/alerts", ok)).toBeNull();
		expect((await post("/alerts", { ...ok, origin: "https://evil.example" }))?.status).toBe(403);
		expect((await post("/alerts", { ...ok, "content-length": "999999" }))?.status).toBe(413);
		expect((await post("/alerts", { origin: SITE }))?.status).toBe(413);
		expect(await post("/api/ingest", { "content-length": "999999" })).toBeNull();
	});

	it("limits writes, and lets visitors in if the limiter itself fails", async () => {
		const r = () => req("/alerts", { method: "POST" });
		expect((await guard(r(), { WRITES: limiter(false) }))?.status).toBe(429);
		expect(await guard(r(), { WRITES: limiter(true) })).toBeNull();
		const down = { limit: () => Promise.reject(new Error("x")) } as unknown as RateLimit;
		expect(await overLimit(down, "k")).toBe(false);
	});

	it("counts an IPv6 network as one visitor", () => {
		const k = (ip: string) => clientKey(req("/", { headers: { "cf-connecting-ip": ip } }));
		expect(k("2001:db8:1:2:aaaa::1")).toBe(k("2001:db8:1:2:bbbb:1:2:3"));
		expect(k("2001:db8::1")).toBe("2001:db8:0:0::/64");
		expect(k("1.2.3.4")).toBe("1.2.3.4");
	});
});

describe("member hint", () => {
	const hint = (cookie: string) => {
		const res = new Response("x");
		syncMemberHint(req("/", { headers: { cookie } }), res);
		return res.headers.get("set-cookie");
	};
	it("follows the session, and says nothing when already right", () => {
		const session = "__Secure-better-auth.session_token=abc";
		expect(hint(session)).toContain("zy_member=1; Path=/; Max-Age=2592000");
		expect(hint(`${session}; zy_member=1`)).toBeNull();
		expect(hint("zy_member=1")).toContain("zy_member=; Path=/; Max-Age=0");
		expect(hint("")).toBeNull();
		expect(hint("better-auth.state=x")).toBeNull();
	});
});
