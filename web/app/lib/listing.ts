import { z } from "zod";

/** One public listing, exactly as `python -m tracker site` writes it to data/site.json. */
export const TECH_CATEGORIES = [
	"swe",
	"data_ml",
	"quant",
	"hardware",
	"product",
	"core",
	"other", // the title does not say; the tracker counts it as tech
] as const;
export const CATEGORIES = [
	...TECH_CATEGORIES,
	"finance",
	"hr",
	"marketing",
	"business",
	"non_tech",
] as const;
export const TERMS = ["summer", "winter", "six_month", "other", "unknown"] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}/);

export const listingSchema = z.object({
	id: z.string().min(1).max(300),
	company: z.string().min(1).max(200),
	company_slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
	title: z.string().min(1).max(300),
	category: z.enum(CATEGORIES),
	cities: z.array(z.string().max(60)).max(20),
	is_remote: z.boolean(),
	// Only ever link to the official page, over https.
	url: z.string().url().startsWith("https://").max(2000),
	first_seen: isoDate,
	date_posted: isoDate.nullable(),
	batches: z.array(z.number().int().min(2000).max(2100)).max(10),
	term: z.enum(TERMS),
	start_year: z.number().int().min(2000).max(2100).nullable(),
	duration_months: z.number().int().min(1).max(24).nullable(),
	// Optional: a copy saved before these existed is still shown.
	degrees: z
		.array(z.enum(["UG", "PG", "MBA"]))
		.max(3)
		.optional(),
	stipend: z.string().max(80).nullish(),
	skills: z.array(z.string().max(40)).max(5).optional(),
	status: z.enum(["open", "closed"]),
	closed_at: isoDate.nullable(),
});
export type Listing = z.infer<typeof listingSchema>;

export const healthSchema = z.object({
	company_slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
	last_success: isoDate.nullable(),
	consecutive_failures: z.number().int().min(0),
	last_error: z.string().max(500).nullable(),
	last_count: z.number().int().min(0).nullable(),
	zero_since: isoDate.nullable(),
	failure_alerted: z.boolean(),
});
export type Health = z.infer<typeof healthSchema>;

export const ingestSchema = z.object({
	listings: z.array(listingSchema).max(5000),
	health: z.array(healthSchema).max(2000),
	// company slug -> "YYYY-MM" -> postings first seen that month (tracker/history.py)
	history: z
		.record(
			z.string().max(80),
			z.record(z.string().regex(/^\d{4}-\d{2}$/), z.number().int().min(0).max(100_000)),
		)
		.optional(),
});
export type IngestPayload = z.infer<typeof ingestSchema>;
