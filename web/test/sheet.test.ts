import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "~/.server/db";
import { saveResume } from "~/.server/kit";
import { givePass } from "~/.server/pass";
import {
	checkedSheet,
	getSheet,
	makeSheet,
	type Sheet,
	sheetRole,
	sheetsLeft,
} from "~/.server/sheet";
import { makeD1 } from "./helpers/d1";

const BULLET = "Built a results portal in Python used by 200 students";
const RESUME = `Asha Rao\nB.Tech Computer Science, 2027\n- ${BULLET}\n- Led the coding club for one year\n- Solved data structures problems every week in Java and practised SQL queries`;
const item = (text: string, why: string, about: string | null = null) => ({ text, why, about });
const ANSWER: Sheet = {
	topics: [
		item("Docker basics", "Backend roles often need it."),
		item("Joins", "Your resume shows Kubernetes."),
		item("Recursion", "This company usually asks it."),
		item("Hashing", "Asked in 80% of interviews."),
	],
	projects: [
		item("How did you store the results?", "It is your main project.", BULLET),
		item("How did you scale it?", "It is your main project.", "Ran it for 5000 students"),
		item("Why did you pick Kubernetes?", "It is your main project.", BULLET),
	],
	revise: [item("SQL queries", "You list SQL.")],
	ask: [item("What would I build first?", "It shows interest.")],
};
const ROLE = { id: "x:acme:1", company: "Acme", title: "Intern", url: "https://e.com", skills: [] };
const reply = (body: unknown, status = 200) =>
	(async () =>
		Response.json(
			{ choices: [{ message: { content: JSON.stringify(body) } }] },
			{ status },
		)) as unknown as typeof fetch;
const env = { GROQ_API_KEY: "k" };
const asha = { id: "asha", role: "user" };
const agreed = { job: "", agreed: ["groq"] };

let ctx: Awaited<ReturnType<typeof makeD1>>;
let db: ReturnType<typeof getDb>;
const addUser = (id: string) =>
	ctx.d1
		.prepare(
			"insert into user (id,name,email,created_at,updated_at) values (?1,?1,?1||'@x.test',0,0)",
		)
		.bind(id)
		.run();
beforeAll(async () => {
	ctx = await makeD1();
	db = getDb(ctx.d1);
});
beforeEach(async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	await ctx.d1.batch(["user", "ai_use"].map((t) => ctx.d1.prepare(`delete from ${t}`)));
	await addUser("asha");
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => ctx.dispose());

const ready = async () => {
	await givePass(db, "asha", 1);
	await saveResume(db, "asha", RESUME);
};
const make = (n: number, post = reply(ANSWER)) =>
	makeSheet(db, env, asha, { ...ROLE, id: `x:acme:${n}` }, agreed, post);

describe("sheet checks", () => {
	it("drops claims about the company, and about the student that the resume does not back", () => {
		const s = checkedSheet(ANSWER, {
			resume: RESUME,
			job: "",
			role: "Intern at Acme",
			skills: [],
			student: "",
		});
		expect(s.topics.map((t) => t.text)).toEqual(["Docker basics"]);
		expect(s.projects.map((t) => t.text)).toEqual(["How did you store the results?"]);
		expect(s.revise).toHaveLength(1);
		expect(s.ask).toHaveLength(1);
	});
});

describe("interview sheet", () => {
	it("needs a pass, a resume and consent, and sends nothing without them", async () => {
		const post = vi.fn();
		expect(await makeSheet(db, env, asha, ROLE, agreed, post)).toBe("pass");
		await givePass(db, "asha", 1);
		expect(await makeSheet(db, env, asha, ROLE, agreed, post)).toBe("resume");
		await saveResume(db, "asha", RESUME);
		expect(await makeSheet(db, env, asha, ROLE, { job: "", agreed: [] }, post)).toBe("consent");
		expect(post).not.toHaveBeenCalled();
	});

	it("keeps the sheet and not the description, and reopens it without a new place", async () => {
		await ready();
		const job = "SECRETJOB ".repeat(20);
		expect(await makeSheet(db, env, asha, ROLE, { ...agreed, job }, reply(ANSWER))).toBeNull();
		expect((await getSheet(db, "asha", ROLE.id))?.result.topics).toHaveLength(1);
		const row = await ctx.d1.prepare("select * from sheet").first();
		expect(JSON.stringify(row)).not.toContain("SECRETJOB");
		const post = vi.fn();
		expect(await makeSheet(db, env, asha, ROLE, agreed, post)).toBeNull();
		expect(post).not.toHaveBeenCalled();
		expect(await sheetsLeft(db, "asha")).toBe(4);
	});

	it("stops at five a day, even when two ask for the last place at once", async () => {
		await ready();
		for (let n = 1; n <= 4; n++) expect(await make(n)).toBeNull();
		expect((await Promise.all([make(5), make(6)])).sort()).toEqual([null, "limit"].sort());
		expect(await sheetsLeft(db, "asha")).toBe(0);
	});

	it("gives the place back when the AI fails", async () => {
		await ready();
		expect(await make(1, reply({}, 500))).toBe("failed");
		expect(await make(1, reply({ topics: [] }))).toBe("failed");
		expect(await sheetsLeft(db, "asha")).toBe(5);
	});

	it("shows one student nothing of another's, and goes with the account", async () => {
		await ready();
		await make(1);
		await addUser("ravi");
		expect(await getSheet(db, "ravi", "x:acme:1")).toBeNull();
		await ctx.d1.prepare("delete from user where id='asha'").run();
		expect(await ctx.d1.prepare("select count(*) n from sheet").first("n")).toBe(0);
	});

	it("uses the student's own saved copy once a posting is gone, never someone else's", async () => {
		await ctx.d1
			.prepare(
				"insert into bookmark (user_id,listing_id,company,title,url,created_at) values ('asha','gone','Acme','Intern','https://e.com',0)",
			)
			.run();
		expect(await sheetRole(db, "asha", "gone")).toMatchObject({ company: "Acme", skills: [] });
		expect(await sheetRole(db, "ravi", "gone")).toBeNull();
	});
});
