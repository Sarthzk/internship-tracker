import {
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex,
} from "drizzle-orm/sqlite-core";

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
		degrees: text("degrees").notNull().default("[]"), // JSON array
		stipend: text("stipend"),
		skills: text("skills").notNull().default("[]"), // JSON array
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

/* Better Auth core tables (user, session, account, verification) plus our `role`. Deleting a user
   cascades to everything of theirs: later user tables must reference user.id with onDelete cascade. */
const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" }).notNull();

export const user = sqliteTable("user", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	email: text("email").notNull().unique(),
	emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
	image: text("image"),
	role: text("role").notNull().default("user"), // "user" | "admin"
	// Free application kits used on an account since deleted (free-kits.ts).
	freeKitsBefore: integer("free_kits_before").notNull().default(0),
	createdAt: timestamp("created_at"),
	updatedAt: timestamp("updated_at"),
});

export const session = sqliteTable(
	"session",
	{
		id: text("id").primaryKey(),
		expiresAt: timestamp("expires_at"),
		token: text("token").notNull().unique(),
		createdAt: timestamp("created_at"),
		updatedAt: timestamp("updated_at"),
		ipAddress: text("ip_address"),
		userAgent: text("user_agent"),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
	},
	(t) => [index("session_user").on(t.userId)],
);

export const account = sqliteTable(
	"account",
	{
		id: text("id").primaryKey(),
		accountId: text("account_id").notNull(),
		providerId: text("provider_id").notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		accessToken: text("access_token"),
		refreshToken: text("refresh_token"),
		idToken: text("id_token"),
		accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
		refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
		scope: text("scope"),
		password: text("password"),
		createdAt: timestamp("created_at"),
		updatedAt: timestamp("updated_at"),
	},
	(t) => [
		index("account_user").on(t.userId),
		// Every sign-in looks the account up by this pair; unique also stops a double sign-up race.
		uniqueIndex("account_provider").on(t.providerId, t.accountId),
	],
);

export const verification = sqliteTable(
	"verification",
	{
		id: text("id").primaryKey(),
		identifier: text("identifier").notNull(),
		value: text("value").notNull(),
		expiresAt: timestamp("expires_at"),
		createdAt: integer("created_at", { mode: "timestamp_ms" }),
		updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
	},
	(t) => [index("verification_identifier").on(t.identifier)],
);

/* Personal data. Every row belongs to one user and goes with them on deletion. The listing is kept as a
   small snapshot (not a foreign key) so a bookmark or tracked application survives the listing leaving D1. */
const owner = () =>
	text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" });

export const profile = sqliteTable(
	"profile",
	{
		userId: text("user_id")
			.primaryKey()
			.references(() => user.id, { onDelete: "cascade" }),
		gradYear: integer("grad_year"),
		college: text("college"),
		degree: text("degree"),
		cities: text("cities").notNull().default("[]"), // JSON array
		categories: text("categories").notNull().default("[]"), // JSON array
		alertsOn: integer("alerts_on", { mode: "boolean" }).notNull().default(false),
		emailOn: integer("email_on", { mode: "boolean" }).notNull().default(false), // daily email
		updatedAt: timestamp("updated_at"),
	},
	// Alert matching pages through subscribers in user_id order.
	(t) => [index("profile_alerts").on(t.alertsOn, t.userId)],
);

export const bookmark = sqliteTable(
	"bookmark",
	{
		userId: owner(),
		listingId: text("listing_id").notNull(),
		company: text("company").notNull(),
		title: text("title").notNull(),
		url: text("url").notNull(),
		createdAt: timestamp("created_at"),
	},
	(t) => [
		index("bookmark_user").on(t.userId),
		uniqueIndex("bookmark_unique").on(t.userId, t.listingId),
	],
);

export const APPLICATION_STATUSES = [
	"saved",
	"applied",
	"oa",
	"interview",
	"offer",
	"rejected",
] as const;

export const application = sqliteTable(
	"application",
	{
		id: text("id").primaryKey(),
		userId: owner(),
		listingId: text("listing_id").notNull(),
		company: text("company").notNull(),
		title: text("title").notNull(),
		url: text("url").notNull(),
		status: text("status").notNull().default("saved"),
		notes: text("notes").notNull().default(""),
		appliedAt: integer("applied_at", { mode: "timestamp_ms" }),
		createdAt: timestamp("created_at"),
		updatedAt: timestamp("updated_at"),
	},
	(t) => [
		index("application_user").on(t.userId),
		uniqueIndex("application_unique").on(t.userId, t.listingId),
	],
);

/** Early-access list for personal Telegram alerts. Public form, no account needed. */
export const waitlist = sqliteTable("waitlist", {
	id: integer("id").primaryKey({ autoIncrement: true }),
	name: text("name").notNull(),
	college: text("college").notNull(),
	gradYear: integer("grad_year").notNull(),
	categories: text("categories").notNull(), // JSON array
	cities: text("cities").notNull(), // JSON array
	telegram: text("telegram").notNull().unique(), // lowercase, without @
	createdAt: text("created_at").notNull(),
});

/** One row per alert delivered, or being sent right now. The unique pair is what makes an alert go out
 *  once per user. */
export const notification = sqliteTable(
	"notification",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		listingId: text("listing_id").notNull(),
		sentAt: text("sent_at").notNull(),
	},
	(t) => [
		uniqueIndex("notification_unique").on(t.userId, t.listingId),
		index("notification_sent").on(t.userId, t.sentAt),
	],
);

/** Resume text for the application kit, with contact details removed. */
export const resume = sqliteTable("resume", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	text: text("text").notNull(),
	consentAt: integer("consent_at", { mode: "timestamp_ms" }), // agreed to send it to an AI service
	// Which ones, as ids with commas. Null with a consentAt: agreed when Groq was the only one.
	agreedTo: text("agreed_to"),
	updatedAt: timestamp("updated_at"),
});

/** One application kit per user and role. `result` is null while it is being made. The pasted job
 *  description is never stored. */
export const kit = sqliteTable(
	"kit",
	{
		userId: owner(),
		listingId: text("listing_id").notNull(),
		company: text("company").notNull(),
		title: text("title").notNull(),
		url: text("url").notNull(),
		result: text("result"), // JSON
		// Made with a pass: such a kit never uses up the free ones.
		onPass: integer("on_pass", { mode: "boolean" }).notNull().default(false),
		createdAt: timestamp("created_at"),
	},
	(t) => [
		uniqueIndex("kit_unique").on(t.userId, t.listingId),
		index("kit_created").on(t.createdAt),
	],
);

/** Students who asked to be told when the paid pass opens. */
export const passInterest = sqliteTable("pass_interest", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	createdAt: timestamp("created_at"),
});

/** What a deleted account leaves behind, so a new one does not get the free kits again. Not tied to
 *  any user row on purpose. `identity` is a keyed hash of one way of signing in (free-kits.ts). */
export const freeKitUse = sqliteTable("free_kit_use", {
	identity: text("identity").primaryKey(),
	used: integer("used").notNull(),
});

/** The paid pass, one per user. Active while `endsAt` is in the future. */
export const pass = sqliteTable("pass", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	endsAt: integer("ends_at", { mode: "timestamp_ms" }).notNull(),
	source: text("source", { enum: ["razorpay", "gift"] }).notNull(),
	founder: integer("founder", { mode: "boolean" }).notNull().default(false),
	createdAt: timestamp("created_at"),
	updatedAt: timestamp("updated_at"),
});

/** AI requests taken today, per provider, against its daily cap. */
export const aiUse = sqliteTable(
	"ai_use",
	{
		provider: text("provider").notNull(),
		day: text("day").notNull(), // UTC, YYYY-MM-DD
		n: integer("n").notNull(),
	},
	(t) => [primaryKey({ columns: [t.provider, t.day] })],
);

/** Companies a pass holder watches. The name is kept, like a bookmark's, in case its roles leave D1. */
export const watch = sqliteTable(
	"watch",
	{
		userId: owner(),
		companySlug: text("company_slug").notNull(),
		company: text("company").notNull(),
		createdAt: timestamp("created_at"),
	},
	(t) => [uniqueIndex("watch_unique").on(t.userId, t.companySlug)],
);

/** An interview sheet, one per user and role. An empty result is one being written. */
export const sheet = sqliteTable(
	"sheet",
	{
		userId: owner(),
		listingId: text("listing_id").notNull(),
		company: text("company").notNull(),
		title: text("title").notNull(),
		url: text("url").notNull(),
		result: text("result"),
		createdAt: timestamp("created_at"),
	},
	(t) => [uniqueIndex("sheet_unique").on(t.userId, t.listingId)],
);
