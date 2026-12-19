import { count } from "drizzle-orm";
import { z } from "zod";
import { CATEGORIES } from "~/lib/listing";
import type { Db } from "./db";
import { waitlist } from "./schema";

export const ALERT_CITIES = [
	"Bengaluru",
	"Hyderabad",
	"Pune",
	"Gurugram",
	"Mumbai",
	"Chennai",
	"Noida",
	"Remote",
] as const;

export const waitlistSchema = z.object({
	name: z.string().trim().min(1).max(80),
	college: z.string().trim().min(1).max(120),
	gradYear: z.coerce.number().int().min(2025).max(2032),
	categories: z.array(z.enum(CATEGORIES)).max(7),
	cities: z.array(z.enum(ALERT_CITIES)).max(8),
	telegram: z
		.string()
		.trim()
		.transform((v) => v.replace(/^@/, "").toLowerCase())
		.pipe(
			z
				.string()
				.regex(
					/^[a-z][a-z0-9_]{4,31}$/,
					"Use your Telegram username, 5 to 32 letters, digits or _",
				),
		),
});

/** Returns "joined" or "already" (same Telegram username twice is a quiet success, not an error). */
export async function joinWaitlist(
	db: Db,
	input: z.infer<typeof waitlistSchema>,
): Promise<"joined" | "already"> {
	const res = await db
		.insert(waitlist)
		.values({
			name: input.name,
			college: input.college,
			gradYear: input.gradYear,
			categories: JSON.stringify(input.categories),
			cities: JSON.stringify(input.cities),
			telegram: input.telegram,
			createdAt: new Date().toISOString(),
		})
		.onConflictDoNothing()
		.returning({ id: waitlist.id });
	return res.length ? "joined" : "already";
}

export async function waitlistCount(db: Db): Promise<number> {
	return (await db.select({ n: count() }).from(waitlist))[0]?.n ?? 0;
}
