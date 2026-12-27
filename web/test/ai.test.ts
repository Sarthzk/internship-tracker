import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type AiEnv, aiProviders, aiUsage, ask, PROVIDERS, type Provider } from "~/.server/ai";
import { getDb } from "~/.server/db";
import { getResume, type Kit, makeKit, saveResume } from "~/.server/kit";
import { makeD1 } from "./helpers/d1";

const KEYS = { GROQ_API_KEY: "g", CEREBRAS_API_KEY: "c" };
const BOTH: AiEnv = { ...KEYS, AI_ORDER: "groq,cerebras" };
const RESUME = `Asha Rao, B.Tech Computer Science, 2027\n${"Built a results portal in Python. ".repeat(8)}`;
const ANSWER: Kit = {
	fit: [{ need: "Python", evidence: null }],
	rewrites: [],
	why_company: "I like building internal tools.",
	why_you: "",
	referral: "",
};
const reply = (content: string) =>
	new Response(JSON.stringify({ choices: [{ message: { content } }] }));

let ctx: Awaited<ReturnType<typeof makeD1>>;
let db: ReturnType<typeof getDb>;
/** Where each request went. */
let sent: string[] = [];
/** A fake provider service: `answers` says what each address does, the default being a good answer. */
const service = (answers: Record<string, () => Response> = {}): typeof fetch =>
	(async (url: string) => {
		const id = url.includes("groq") ? "groq" : "cerebras";
		sent.push(id);
		return answers[id]?.() ?? reply('{"ok":true}');
	}) as unknown as typeof fetch;
const put = (env: AiEnv, post = service(), onPass = false) =>
	ask(
		db,
		env,
		aiProviders(env),
		{
			messages: [{ role: "user", content: "x" }],
			check: (r) => ((r as { ok?: boolean }).ok ? { ok: true } : null),
			onPass,
		},
		post,
	);
const down = () => new Response("", { status: 500 });
const limited = () => new Response("", { status: 429 });

beforeAll(async () => {
	ctx = await makeD1();
	db = getDb(ctx.d1);
});
beforeEach(async () => {
	sent = [];
	vi.spyOn(console, "error").mockImplementation(() => {});
	await ctx.d1.prepare("delete from ai_use").run();
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => ctx.dispose());

describe("which providers", () => {
	const ids = (env: AiEnv, all?: Provider[]) => aiProviders(env, all).map((p) => p.id);
	it("uses those named and keyed, in order, Groq alone by default", () => {
		expect(ids(KEYS)).toEqual(["groq"]);
		expect(ids({ ...KEYS, AI_ORDER: " cerebras, groq,nobody,cerebras" })).toEqual([
			"cerebras",
			"groq",
		]);
		expect(ids({ GROQ_API_KEY: "g", AI_ORDER: "cerebras,groq" })).toEqual(["groq"]);
		expect(ids({})).toEqual([]);
	});

	it("never uses one that is not safe for personal data", () => {
		const unsafe = PROVIDERS.map((p) => ({ ...p, personal: p.id !== "cerebras" }));
		expect(ids(BOTH, unsafe)).toEqual(["groq"]);
	});
});

describe("asking", () => {
	it("moves on when one is down, limited or talking nonsense", async () => {
		for (const bad of [down, limited, () => reply("not json"), () => reply("{}")]) {
			sent = [];
			expect(await put(BOTH, service({ groq: bad }))).toEqual({ ok: true });
			expect(sent).toEqual(["groq", "cerebras"]);
		}
	});

	it("tries two at most, then says busy or failed", async () => {
		expect(await put(BOTH, service({ groq: limited, cerebras: down }))).toBe("busy");
		expect(await put(BOTH, service({ groq: down, cerebras: down }))).toBe("failed");
		const three = [...aiProviders(BOTH), aiProviders(BOTH)[0]];
		sent = [];
		await ask(db, BOTH, three, { messages: [], check: () => null, onPass: false }, service());
		expect(sent).toHaveLength(2);
	});

	it("skips a full one and says full when all are", async () => {
		const env = { ...BOTH, AI_CAPS: "groq=1,cerebras=1" };
		expect(await put(env)).toEqual({ ok: true });
		expect(await put(env)).toEqual({ ok: true });
		expect(await put(env)).toBe("full");
		expect(sent).toEqual(["groq", "cerebras"]);
		expect((await aiUsage(db, env)).map((p) => [p.used, p.cap])).toEqual([
			[1, 1],
			[1, 1],
		]);
	});

	it("never lets two requests take the last place", async () => {
		const env = { ...KEYS, AI_CAPS: "groq=1" };
		const results = await Promise.all([put(env), put(env)]);
		expect(results).toContain("full");
		expect(sent).toEqual(["groq"]);
	});

	it("keeps a quarter for pass holders once the pass is switched on", async () => {
		const env = { ...KEYS, AI_CAPS: "groq=4", PASS_MODE: "on" };
		for (let i = 0; i < 3; i++) await put(env);
		expect(await put(env)).toBe("full");
		expect(await put(env, service(), true)).toEqual({ ok: true });
		// Switched off, nothing is held back.
		await ctx.d1.prepare("delete from ai_use").run();
		for (let i = 0; i < 4; i++) expect(await put({ ...env, PASS_MODE: "off" })).toEqual({ ok: true });
	});
});

describe("consent", () => {
	// An admin, so the two-kit free limit does not get in the way.
	const student = { id: "asha", role: "admin" };
	const make = (n: number, env: AiEnv, agreed: string[], post: typeof fetch) =>
		makeKit(
			db,
			env,
			student,
			{ id: `x:acme:${n}`, company: "Acme", title: "Intern", url: "https://example.com" },
			{ job: "We need interns who know Python. ".repeat(5), agreed },
			post,
		);
	const good = () => reply(JSON.stringify(ANSWER));

	beforeEach(async () => {
		await ctx.d1.prepare("delete from user").run();
		await ctx.d1
			.prepare("insert into user (id,name,email,created_at,updated_at) values ('asha','a','a',0,0)")
			.run();
		await saveResume(db, "asha", RESUME);
		// Agreed before there was a choice of provider.
		await ctx.d1.prepare("update resume set consent_at = 1").run();
	});

	it("asks again before a new provider gets the resume", async () => {
		const post = service({ groq: good, cerebras: good });
		expect(await make(1, KEYS, [], post)).toBeNull(); // Groq only: the old yes still counts
		expect(await make(2, BOTH, [], post)).toBe("consent");
		expect(await make(2, BOTH, ["groq"], post)).toBe("consent");
		expect(sent).toEqual(["groq"]);
		expect(await make(2, BOTH, ["groq", "cerebras"], post)).toBeNull();
		expect((await getResume(db, "asha"))?.agreedTo).toBe("groq,cerebras");
		expect(await make(3, { ...KEYS, AI_ORDER: "cerebras" }, [], post)).toBeNull();
		expect(sent).toEqual(["groq", "groq", "cerebras"]);
	});
});
