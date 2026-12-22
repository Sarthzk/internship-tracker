import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
	type AlertJob, consumeAlerts, DAILY_LIMIT, enqueueAlerts, formatAlert, matches, PER_MESSAGE, type Send, type Subscriber, SUBSCRIBERS_PER_PAGE, telegramSender,
} from "~/.server/alerts";
import { getDb } from "~/.server/db";
import { toRow } from "~/.server/ingest";
import { listings } from "~/.server/schema";
import type { Listing } from "~/lib/listing";
import { makeD1 } from "./helpers/d1";

const L = (n: number, over: Partial<Listing> = {}): Listing => ({
	id: `greenhouse:acme:${n}`, company: "Acme <Co>", company_slug: "acme", title: `Intern ${n}`, category: "swe", cities: ["Pune"],
	is_remote: false, url: `https://example.com/${n}`, first_seen: new Date().toISOString(), date_posted: null, batches: [], term: "unknown",
	start_year: null, duration_months: null, status: "open", closed_at: null, ...over,
});
const S = (over: Partial<Subscriber> = {}): Subscriber => ({ userId: "u", chatId: "1", gradYear: null, cities: [], categories: [], ...over });

describe("matches", () => {
	it("treats empty preferences as anything and never guesses a batch", () => {
		expect(matches(L(1), S())).toBe(true);
		expect(matches(L(1), S({ categories: ["quant"] }))).toBe(false);
		expect(matches(L(1), S({ cities: ["Bengaluru"] }))).toBe(false);
		expect(matches(L(1, { is_remote: true, cities: [] }), S({ cities: ["Remote"] }))).toBe(true);
		expect(matches(L(1), S({ gradYear: 2027 }))).toBe(true); // batch not stated: not held back
		expect(matches(L(1, { batches: [2028] }), S({ gradYear: 2027 }))).toBe(false);
		expect(matches(L(1, { batches: [2027, 2028] }), S({ gradYear: 2027 }))).toBe(true);
	});
	it("escapes HTML in the message", () => {
		expect(formatAlert(L(1))).toContain("Acme &lt;Co&gt;");
	});
});

/** Stands in for Cloudflare Queues: keeps what was sent and hands it to the consumer one message at a time. */
function fakeQueue() {
	const jobs: { body: AlertJob; attempts: number }[] = [];
	const queue = {
		send: async (body: AlertJob) => void jobs.push({ body: structuredClone(body), attempts: 1 }),
		sendBatch: async (all: Iterable<{ body: AlertJob }>) => {
			for (const m of all) await queue.send(m.body);
		},
	};
	return { jobs, queue };
}

describe("alert queue", () => {
	let ctx: Awaited<ReturnType<typeof makeD1>>;
	let db: ReturnType<typeof getDb>;
	let q: ReturnType<typeof fakeQueue>;
	const sent: string[] = []; // "chat id|title"
	const ok: Send = async (chat, html) => {
		sent.push(`${chat}|${html.split("\n")[0]}`);
		return "ok";
	};
	const count = async (sql: string) => (await ctx.d1.prepare(sql).first<{ n: number }>())?.n;
	const rows = () => count("select count(*) n from notification");

	/** Deliver one message; returns "ack" or the retry delay in seconds. */
	async function deliver(job: { body: AlertJob; attempts: number }, send: Send) {
		let outcome: "ack" | number | undefined;
		const message = {
			...job, id: "m", timestamp: new Date(),
			ack: () => void (outcome ??= "ack"),
			retry: (o?: { delaySeconds?: number }) => void (outcome ??= o?.delaySeconds ?? 0),
		};
		await consumeAlerts([message], { db, queue: q.queue, send });
		return outcome;
	}
	async function drain(send: Send) {
		for (let job = q.jobs.shift(); job; job = q.jobs.shift()) expect(await deliver(job, send)).toBe("ack");
	}
	async function addUser(id: string, chat: string | null, on = true) {
		const t = Date.now();
		await ctx.d1.batch([
			ctx.d1.prepare("insert into user (id,name,email,created_at,updated_at) values (?1,?1,?1||'@x.test',?2,?2)").bind(id, t),
			ctx.d1.prepare("insert into account (id,account_id,provider_id,user_id,created_at,updated_at) values (?1,?2,?3,?1,?4,?4)").bind(id, chat ?? `g-${id}`, chat ? "telegram" : "google", t),
			ctx.d1.prepare("insert into profile (user_id,cities,categories,alerts_on,updated_at) values (?1,'[\"Pune\"]','[]',?2,?3)").bind(id, on ? 1 : 0, t),
		]);
	}
	async function addListings(from: number, n: number, over: Partial<Listing> = {}) {
		const all = Array.from({ length: n }, (_, i) => L(from + i, over));
		for (const l of all) await db.insert(listings).values(toRow(l, l.first_seen));
		return all.map((l) => l.id);
	}

	beforeAll(async () => {
		ctx = await makeD1();
		db = getDb(ctx.d1);
	});
	beforeEach(async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		await ctx.d1.batch(["notification", "listings", "user"].map((t) => ctx.d1.prepare(`delete from ${t}`)));
		sent.length = 0;
		q = fakeQueue();
	});
	afterEach(() => vi.restoreAllMocks());
	afterAll(() => ctx.dispose());

	it("alerts matching Telegram users with alerts on, and skips hidden, closed and unknown listings", async () => {
		await addUser("A", "111");
		await addUser("B", null);
		await addUser("C", "333", false);
		const [open] = await addListings(1, 1);
		const [hidden] = await addListings(2, 1);
		await ctx.d1.prepare("update listings set hidden=1 where id=?").bind(hidden).run();
		const closed = await addListings(3, 1, { status: "closed" });
		const elsewhere = await addListings(4, 1, { cities: ["Delhi"] });
		await enqueueAlerts(q.queue, [open as string, hidden as string, ...closed, ...elsewhere, "gone"]);
		await drain(ok);
		expect(sent).toEqual(["111|<b>Intern 1</b>"]);
		expect(await rows()).toBe(1);
	});

	it("pages through every subscriber and keeps each send message small", async () => {
		const n = SUBSCRIBERS_PER_PAGE + 5;
		for (let i = 0; i < n; i++) await addUser(`u${String(i).padStart(4, "0")}`, String(1000 + i));
		await enqueueAlerts(q.queue, await addListings(1, 2));
		let sends = 0;
		for (let job = q.jobs.shift(); job; job = q.jobs.shift()) {
			if (job.body.kind === "send") {
				sends++;
				expect(job.body.alerts.length).toBeLessThanOrEqual(PER_MESSAGE);
			}
			expect(await deliver(job, ok)).toBe("ack");
		}
		expect(sent).toHaveLength(2 * n);
		expect(new Set(sent).size).toBe(2 * n);
		expect(sends).toBe(Math.ceil((2 * SUBSCRIBERS_PER_PAGE) / PER_MESSAGE) + 1);
	});

	it("sends once when messages are delivered twice, also at the same time", async () => {
		await addUser("A", "111");
		const ids = await addListings(1, 3);
		await enqueueAlerts(q.queue, ids);
		const match = q.jobs.shift();
		if (!match) throw new Error("no match message");
		await deliver(match, ok);
		await deliver(match, ok); // duplicate match: queues the same alerts again
		expect(q.jobs).toHaveLength(2);
		await Promise.all(q.jobs.map((j) => deliver(j, ok)));
		await Promise.all(q.jobs.map((j) => deliver(j, ok)));
		expect(sent).toHaveLength(3);
		q.jobs.length = 0;
		await deliver(match, ok); // everything is already recorded: nothing left to queue
		expect(q.jobs).toHaveLength(0);
	});

	it("caps a user at the daily limit, across separate runs", async () => {
		await addUser("A", "111");
		await enqueueAlerts(q.queue, await addListings(1, 5));
		await drain(ok);
		await enqueueAlerts(q.queue, await addListings(100, 130)); // two match messages
		await drain(ok);
		expect(sent).toHaveLength(DAILY_LIMIT);
		await ctx.d1.prepare("update notification set sent_at='2020-01-01T00:00:00.000Z'").run();
		await enqueueAlerts(q.queue, await addListings(500, 1));
		await drain(ok);
		expect(sent).toHaveLength(DAILY_LIMIT + 1);
	});

	it("on 429 stops, waits as long as Telegram asks, then sends only what is left", async () => {
		await addUser("A", "111");
		await enqueueAlerts(q.queue, await addListings(1, 4));
		const match = q.jobs.shift();
		if (!match) throw new Error("no match message");
		await deliver(match, ok);
		const [job] = q.jobs;
		if (!job) throw new Error("no send message");
		let calls = 0;
		const limited: Send = async (c, h) => (++calls === 3 ? { retryAfter: 35 } : ok(c, h));
		expect(await deliver(job, limited)).toBe(35);
		expect(calls).toBe(3); // nothing after the 429
		expect(await rows()).toBe(2);
		expect(await deliver({ ...job, attempts: 2 }, ok)).toBe("ack");
		expect(sent).toHaveLength(4);
		expect(new Set(sent).size).toBe(4);
	});

	it("on a server error still sends the others and retries the failed one with growing delays", async () => {
		await addUser("A", "111");
		await addUser("B", "222");
		await enqueueAlerts(q.queue, await addListings(1, 1));
		const match = q.jobs.shift();
		if (!match) throw new Error("no match message");
		await deliver(match, ok);
		const [job] = q.jobs;
		if (!job) throw new Error("no send message");
		const flaky: Send = async (c, h) => (c === "111" ? "failed" : ok(c, h));
		expect(await deliver(job, flaky)).toBe(30);
		expect(await deliver({ ...job, attempts: 2 }, flaky)).toBe(60);
		expect(await deliver({ ...job, attempts: 50 }, flaky)).toBe(3600);
		expect(sent).toEqual(["222|<b>Intern 1</b>"]);
		expect(await rows()).toBe(1); // the failed one is not recorded as sent
		expect(await deliver({ ...job, attempts: 3 }, ok)).toBe("ack");
		expect(sent).toHaveLength(2);
	});

	it("turns alerts off when the user blocked the bot, and drops a message Telegram rejects", async () => {
		await addUser("A", "111");
		await addUser("B", "222");
		await enqueueAlerts(q.queue, await addListings(1, 2));
		let calls = 0;
		await drain(async (c) => (calls++, c === "111" ? "blocked" : "rejected"));
		expect(calls).toBe(3); // A once (then off), B twice
		expect(await count("select count(*) n from profile where alerts_on=1")).toBe(1);
		expect(await rows()).toBe(0);
	});

	it("retries when the database or the queue fails", async () => {
		await addUser("A", "111");
		await enqueueAlerts(q.queue, await addListings(1, 1));
		const [match] = q.jobs;
		if (!match) throw new Error("no match message");
		q.queue.sendBatch = async () => {
			throw new Error("queue down");
		};
		expect(await deliver(match, ok)).toBe(30);
	});

	it("finds subscribers through the index", async () => {
		const plan = await ctx.d1.prepare("explain query plan select user_id from profile where alerts_on=1 and user_id>'' order by user_id limit 100").all<{ detail: string }>();
		expect(plan.results.map((r) => r.detail).join()).toContain("profile_alerts");
	});
});

describe("telegramSender", () => {
	afterEach(() => vi.unstubAllGlobals());
	const answer = (status: number, body: unknown = {}) => {
		vi.stubGlobal("fetch", async () => Response.json(body, { status }));
		return telegramSender("SECRET")("1", "hi");
	};
	it("maps Telegram's answers", async () => {
		expect(await answer(200)).toBe("ok");
		expect(await answer(403)).toBe("blocked");
		expect(await answer(400)).toBe("rejected");
		expect(await answer(502)).toBe("failed");
		expect(await answer(401)).toBe("failed"); // our token is wrong: keep the alert
		expect(await answer(429, { parameters: { retry_after: 7 } })).toEqual({ retryAfter: 7 });
		expect(await answer(429, "?")).toBe("failed");
	});
	it("never logs or throws a network error, whose text can hold the token", async () => {
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		vi.stubGlobal("fetch", async () => {
			throw new Error("https://api.telegram.org/botSECRET/sendMessage");
		});
		expect(await telegramSender("SECRET")("1", "hi")).toBe("failed");
		expect(log).not.toHaveBeenCalled();
		log.mockRestore();
	});
});
