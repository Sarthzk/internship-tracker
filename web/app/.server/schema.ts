import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** Read copy of data/site.json. The git repo stays the source of truth. */
export const listings = sqliteTable(
	"listings",
	{
		id: text("id").primaryKey(),
		company: text("company").notNull(),
		companySlug: text("company_slug").notNull(),
		title: text("title").notNull(),
		category: text("category").notNull(),
		cities: text("cities").notNull(), // JSON array
		isRemote: integer("is_remote", { mode: "boolean" }).notNull(),
		url: text("url").notNull(),
		firstSeen: text("first_seen").notNull(),
		datePosted: text("date_posted"),
		batches: text("batches").notNull(), // JSON array
		term: text("term").notNull(),
		startYear: integer("start_year"),
		durationMonths: integer("duration_months"),
		status: text("status").notNull(),
		closedAt: text("closed_at"),
		hidden: integer("hidden", { mode: "boolean" }).notNull().default(false), // admin switch, kept across ingests
		updatedAt: text("updated_at").notNull(),
	},
	(t) => [
		index("listings_status_first_seen").on(t.status, t.firstSeen),
		index("listings_category").on(t.category),
		index("listings_company").on(t.companySlug),
	],
);

export const trackerHealth = sqliteTable("tracker_health", {
	companySlug: text("company_slug").primaryKey(),
	lastSuccess: text("last_success"),
	consecutiveFailures: integer("consecutive_failures").notNull(),
	lastError: text("last_error"),
	lastCount: integer("last_count"),
	zeroSince: text("zero_since"),
	failureAlerted: integer("failure_alerted", { mode: "boolean" }).notNull(),
	updatedAt: text("updated_at").notNull(),
});

/** One row per ingest that changed something. */
export const ingestLog = sqliteTable("ingest_log", {
	id: integer("id").primaryKey({ autoIncrement: true }),
	at: text("at").notNull(),
	listingCount: integer("listing_count").notNull(),
	newCount: integer("new_count").notNull(),
	changedCount: integer("changed_count").notNull(),
	removedCount: integer("removed_count").notNull(),
	newIds: text("new_ids").notNull(), // JSON array
});

/** Small key/value facts, e.g. when the tracker last delivered data ("updated 12 min ago"). */
export const meta = sqliteTable("meta", {
	key: text("key").primaryKey(),
	value: text("value").notNull(),
});
