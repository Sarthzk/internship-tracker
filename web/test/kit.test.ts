import { rememberFreeKits, restoreFreeKits } from "~/.server/free-kits";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "~/.server/db";
import {
	checked,
	getKit,
	invented,
	type Kit,
	kitsLeft,
	makeKit,
	saveResume,
	scrub,
} from "~/.server/kit";
import { makeD1 } from "./helpers/d1";

const BULLET = "Built a results portal in Python used by 200 students";
const RESUME = `Asha Rao\nB.Tech Computer Science, 2027\n- ${BULLET}\n- Led the coding club for one year\n- Solved data structures problems every week in Java and practised SQL queries`;
const JOB =
	"We need interns who know Python and Kubernetes. You will build internal tools with our platform team in Pune.";
const ANSWER: Kit = {
	fit: [
		{ need: "Python", evidence: BULLET },
		{ need: "Kubernetes", evidence: "Ran Kubernetes clusters" },
	],
	rewrites: [
		{ old: BULLET, new: "Shipped a Python results portal for 200 students" },
		{ old: BULLET, new: "Shipped a portal for 5000 students" },
		{ old: BULLET, new: "Shipped a portal on Kubernetes" },
		{ old: "Never wrote this line at all", new: "Python" },
	],
	why_company: "I like building internal tools.",
	why_you: "I cut costs by 40%.",
	referral: "Could you refer me for the role?",
};
const L = (n: number) => ({
	id: `x:acme:${n}`,
	company: "Acme",
	title: `Intern ${n}`,
	url: `https://example.com/${n}`,
});

describe("checks", () => {
	it("removes contact details and keeps the rest", () => {
		const out = scrub(
			"asha@x.example +91 98765 43210 | 987-654-3210 github.com/asha https://a.dev\nNode.js, 2023 - 2027, 9.1 CGPA",
		);
		expect(out).not.toMatch(/@|98765|987-654|github|https/);
		expect(out).toContain("Node.js, 2023 - 2027, 9.1 CGPA");
	});
	it("refuses numbers and skills the resume does not have", () => {
		expect(invented("Python for 200 students", RESUME)).toBe(false);
		expect(invented("for 300 students", RESUME)).toBe(true);
		expect(invented("Docker", RESUME)).toBe(true);
	});
	it("drops a guessed year of study, sentence by sentence", () => {
		const k = checked(
			{ ...ANSWER, why_you: "I am a final-year student. I built a portal in Python." },
			RESUME,
			"Intern at Acme",
		);
		expect(k.why_you).toBe("I built a portal in Python.");
		expect(invented("As a third year student", "I am a third year student")).toBe(false);
	});
	it("keeps only what traces back to the resume", () => {
		const k = checked(ANSWER, RESUME, "Intern at Acme");
		expect(k.fit).toEqual([
			{ need: "Python", evidence: BULLET },
			{ need: "Kubernetes", evidence: null },
		]);
		expect(k.rewrites).toHaveLength(1);
		expect(k.why_you).toBe("");
		expect(k.why_company).toBe(ANSWER.why_company);
	});
});

describe("free kits after a deleted account", () => {
	it("follows the proven address to another way of signing in", async () => {
		const ctx = await makeD1();
		const db = getDb(ctx.d1);
		const add = (id: string, provider: string) =>
			ctx.d1.batch([
				ctx.d1.prepare("insert into user (id,name,email,email_verified,created_at,updated_at) values (?1,?1,'A@x.test',1,0,0)").bind(id),
				ctx.d1.prepare("insert into account (id,account_id,provider_id,user_id,created_at,updated_at) values (?1,?1,?2,?1,0,0)").bind(id, provider),
			]);
		await add("old", "google");
		await ctx.d1.prepare("insert into kit (user_id,listing_id,company,title,url,created_at) values ('old','l','c','t','u',0)").run();
		await rememberFreeKits(db, "secret", "old");
		await ctx.d1.prepare("delete from user where id = 'old'").run();
		await add("new", "github");
		await restoreFreeKits(db, "secret", "new");
		expect(await kitsLeft(db, { id: "new", role: "user" })).toBe(1);
		await ctx.dispose();
	});
});

describe("making a kit", () => {
	let ctx: Awaited<ReturnType<typeof makeD1>>;
	let db: ReturnType<typeof getDb>;
	const student = { id: "asha", role: "user" };
	const ok = vi.fn(
		async (..._: Parameters<typeof fetch>) =>
			new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(ANSWER) } }] })),
	);
	const make = (n: number, post: typeof fetch = ok, user = student, agreed = true) =>
		makeKit(db, { GROQ_API_KEY: "k" }, user, L(n), { job: JOB, agreed: agreed ? ["groq"] : [] }, post);
	const addUser = (id: string) =>
		ctx.d1
			.prepare("insert into user (id,name,email,created_at,updated_at) values (?1,?1,?1,0,0)")
			.bind(id)
			.run();

	beforeAll(async () => {
		ctx = await makeD1();
		db = getDb(ctx.d1);
	});
	beforeEach(async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		await ctx.d1.prepare("delete from user").run();
		await addUser("asha");
		await saveResume(db, "asha", RESUME);
		ok.mockClear();
	});
	afterEach(() => vi.restoreAllMocks());
	afterAll(() => ctx.dispose());

	it("needs a resume and a yes before anything is sent", async () => {
		expect(await make(1, ok, student, false)).toBe("consent");
		await addUser("ravi");
		expect(await make(1, ok, { id: "ravi", role: "user" })).toBe("resume");
		expect(await saveResume(db, "ravi", "too short")).toBe(false);
		expect(ok).not.toHaveBeenCalled();
	});

	it("stores the kit, not the job description, and asks consent once", async () => {
		expect(await make(1)).toBeNull();
		expect((await getKit(db, "asha", "x:acme:1"))?.result.rewrites).toHaveLength(1);
		const rows = await ctx.d1.prepare("select * from kit").all();
		expect(JSON.stringify(rows.results)).not.toContain("platform team");
		expect(await make(1, ok, student, false)).toBeNull(); // reopened, not remade
		expect(ok).toHaveBeenCalledTimes(1);
		expect(await kitsLeft(db, student)).toBe(1);
	});

	it("never gives more than two, even at once", async () => {
		const results = await Promise.all([make(1), make(2), make(3)]);
		expect(results.filter((r) => r === null)).toHaveLength(2);
		expect(results).toContain("limit");
		expect(ok).toHaveBeenCalledTimes(2);
	});

	it("does not count a kit that failed", async () => {
		expect(await make(1, async () => new Response("", { status: 429 }))).toBe("busy");
		expect(await make(1, async () => new Response("", { status: 500 }))).toBe("failed");
		expect(await make(1, async () => new Response("not json"))).toBe("failed");
		expect(await kitsLeft(db, student)).toBe(2);
	});

});
