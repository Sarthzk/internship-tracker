import { describe, expect, it, vi } from "vitest";
import { clientKey, guard, overLimit } from "../workers/guard";
import { isShared, normalize, sharedPage } from "../workers/page-cache";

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

	it("keeps signed-in visitors, personal pages and writes out", () => {
		expect(isShared(req("/"))).toBe(true);
		expect(isShared(req("/c/google.data"))).toBe(true);
		const cookie = "__Secure-better-auth.session_token=abc";
		expect(isShared(req("/", { headers: { cookie } }))).toBe(false);
		for (const p of ["/account", "/saved", "/admin", "/login", "/api/auth/get-session"])
			expect(isShared(req(p))).toBe(false);
		expect(isShared(req("/", { method: "POST" }))).toBe(false);
	});

	it("gives equal pages one address and keeps real filters", () => {
		const n = (p: string) => normalize(new URL(SITE + p)).search;
		expect(n("/?city=Pune&category=swe&x=1")).toBe(n("/?category=swe&city=Pune"));
		expect(n("/?category=swe&city=Pune")).toBe("?category=swe&city=Pune");
		expect(n("/stats?category=swe")).toBe("");
		expect(n("/_root.data?_routes=routes%2Fhome")).toBe("?_routes=routes%2Fhome");
	});
});

describe("guard", () => {
	const post = (path: string, headers: Record<string, string>, body = "a=1") =>
		guard(req(path, { method: "POST", body, headers }), {});

	it("stops scanners but not real or well-known paths", async () => {
		for (const p of ["/.git/config", "/.env", "/wp-login.php", "/a/.aws/credentials", "/backup.sql"])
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
