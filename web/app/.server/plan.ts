import { and, eq, gt } from "drizzle-orm";
import type { Db } from "./db";
import { pass } from "./schema";

/** The launch switch for the paid pass: "off" (default), "admin" or "on". It hides what is new;
 *  a pass someone already holds keeps working in every mode. */
export function passMode(env: { PASS_MODE?: string }): "off" | "admin" | "on" {
	return env.PASS_MODE === "admin" || env.PASS_MODE === "on" ? env.PASS_MODE : "off";
}

/** Admins count as pass holders. */
export async function hasPass(db: Db, user: { id: string; role: string }, now = Date.now()) {
	if (user.role === "admin") return true;
	const rows = await db
		.select({ userId: pass.userId })
		.from(pass)
		.where(and(eq(pass.userId, user.id), gt(pass.endsAt, new Date(now))));
	return rows.length > 0;
}

/** What each account may use. Every limit lives here. */
export function limits(withPass: boolean) {
	// kitHours null: free kits are counted for the life of the account, pass kits in a rolling window.
	return withPass
		? { kits: 10, kitHours: 24, sheets: 5, watches: 20, alerts: 20 }
		: { kits: 2, kitHours: null, sheets: 0, watches: 0, alerts: 0 };
}

/** All students together, per day: the AI service's free plan allows about 100 requests. */
export const KITS_PER_DAY = 80;
