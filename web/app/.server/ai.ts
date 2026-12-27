import { eq, sql } from "drizzle-orm";
import type { Db } from "./db";
import { passMode } from "./plan";
import { aiUse } from "./schema";

/* Every AI request goes through here. Providers speak the OpenAI chat interface; which are used, in
 * what order and how often a day are settings. */

export type AiEnv = {
	GROQ_API_KEY?: string;
	CEREBRAS_API_KEY?: string;
	AI_ORDER?: string;
	AI_CAPS?: string;
	PASS_MODE?: string;
};

export type Provider = {
	id: string;
	name: string;
	url: string;
	model: string;
	keyName: "GROQ_API_KEY" | "CEREBRAS_API_KEY";
	extra: Record<string, unknown>;
	/** May receive a resume: its terms say it does not train on what we send. Read them first. */
	personal: boolean;
	/** Requests a day, unless AI_CAPS says otherwise. */
	cap: number;
};

// One account per company. A new provider is one entry here, its key and its name in AI_ORDER.
export const PROVIDERS: Provider[] = [
	{
		id: "groq",
		name: "Groq",
		url: "https://api.groq.com/openai/v1/chat/completions",
		// A production model: Groq's data agreement does not cover its preview models.
		model: "openai/gpt-oss-120b",
		keyName: "GROQ_API_KEY",
		extra: { include_reasoning: false },
		personal: true,
		cap: 80, // the free plan allows about 100
	},
	{
		id: "cerebras",
		name: "Cerebras",
		url: "https://api.cerebras.ai/v1/chat/completions",
		model: "gpt-oss-120b",
		keyName: "CEREBRAS_API_KEY",
		extra: {},
		personal: true,
		cap: 50,
	},
];

/** The providers in use for resumes, in order: named in AI_ORDER, keyed and safe for personal data. */
export function aiProviders(env: AiEnv, all = PROVIDERS): Provider[] {
	const order = new Set((env.AI_ORDER || "groq").split(",").map((id) => id.trim()));
	return [...order].flatMap(
		(id) => all.find((p) => p.id === id && p.personal && env[p.keyName]) ?? [],
	);
}

export const aiReady = (env: AiEnv) => aiProviders(env).length > 0;

/** "Groq" or "Groq or Cerebras". */
export const aiNames = (providers: Provider[]) =>
	new Intl.ListFormat("en", { type: "disjunction" }).format(providers.map((p) => p.name));

/** AI_CAPS looks like "groq=80,cerebras=40". */
function capOf(env: AiEnv, p: Provider) {
	const set = env.AI_CAPS?.split(",")
		.map((part) => part.split("=").map((s) => s.trim()))
		.find(([id]) => id === p.id)?.[1];
	return set && /^\d+$/.test(set) ? Number(set) : p.cap;
}

// Kept back for pass holders once the pass is switched on.
const PASS_SHARE = 0.25;
const TOTAL_MS = 40_000;
const FIRST_MS = 25_000; // leaves the second provider time to answer

const today = () => new Date().toISOString().slice(0, 10);

/** Counted before the request, in one statement: two requests can never both take the last place. */
async function takePlace(db: Db, provider: string, limit: number) {
	if (limit < 1) return false;
	const taken =
		await db.all(sql`insert into ai_use (provider, day, n) values (${provider}, ${today()}, 1)
		on conflict (provider, day) do update set n = n + 1 where n < ${limit}
		returning n`);
	return taken.length > 0;
}

export type Message = { role: "system" | "user"; content: string };
export type Unanswered = "busy" | "full" | "failed";

/** Asks up to two providers, inside one time limit. `check` turns the JSON reply into an answer, or
 *  null to refuse it. "full": nobody has a place left today. */
export async function ask<T extends object>(
	db: Db,
	env: AiEnv,
	providers: Provider[],
	{
		messages,
		check,
		onPass,
	}: { messages: Message[]; check: (reply: unknown) => T | null; onPass: boolean },
	post: typeof fetch = fetch,
): Promise<T | Unanswered> {
	const deadline = Date.now() + TOTAL_MS;
	const reserve = !onPass && passMode(env) !== "off";
	let tries = 0;
	let limited = false;
	for (const p of providers) {
		const left = deadline - Date.now();
		if (tries === 2 || left < 1000) break;
		const cap = capOf(env, p);
		if (!(await takePlace(db, p.id, reserve ? cap - Math.ceil(cap * PASS_SHARE) : cap))) continue;
		tries++;
		try {
			const res = await post(p.url, {
				method: "POST",
				headers: { Authorization: `Bearer ${env[p.keyName]}`, "Content-Type": "application/json" },
				body: JSON.stringify({
					model: p.model,
					messages,
					response_format: { type: "json_object" },
					reasoning_effort: "low",
					temperature: 0.4,
					max_completion_tokens: 2800, // reasoning uses part of it
					...p.extra,
				}),
				signal: AbortSignal.timeout(
					tries === 1 && providers.length > 1 ? Math.min(FIRST_MS, left) : left,
				),
			});
			if (!res.ok) {
				// The status only: an error body can repeat the resume.
				console.error(JSON.stringify({ event: "ai_failed", provider: p.id, status: res.status }));
				await res.body?.cancel();
				limited ||= res.status === 429;
				continue;
			}
			const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
			const answer = check(JSON.parse(body.choices?.[0]?.message?.content ?? ""));
			if (answer) return answer;
		} catch {
			console.error(JSON.stringify({ event: "ai_failed", provider: p.id }));
		}
	}
	if (!tries) return "full";
	return limited ? "busy" : "failed";
}

/** Admin: how full each provider in use is today. */
export async function aiUsage(db: Db, env: AiEnv) {
	const rows = await db.select().from(aiUse).where(eq(aiUse.day, today()));
	return aiProviders(env).map((p) => ({
		name: p.name,
		used: rows.find((r) => r.provider === p.id)?.n ?? 0,
		cap: capOf(env, p),
	}));
}
