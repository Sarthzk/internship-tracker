import { eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { type Health, type IngestPayload, type Listing, listingSchema } from "~/lib/listing";
import type { Db } from "./db";
import { ingestLog, listings, meta, trackerHealth } from "./schema";

/** D1 allows 100 bound parameters per statement and a bounded batch; stay well inside both. */
const BATCH = 40;
const DELETE_CHUNK = 90;
/** A payload far smaller than what we hold is more likely a broken run than reality. */
const MIN_KEEP_RATIO = 0.5;
const MIN_EXISTING_FOR_GUARD = 20;

export class IngestRefused extends Error {}

type Row = typeof listings.$inferInsert;

export function toRow(l: Listing, now: string): Omit<Row, "hidden"> {
	return {
		id: l.id,
		company: l.company,
		companySlug: l.company_slug,
		title: l.title,
		category: l.category,
		cities: JSON.stringify(l.cities),
		isRemote: l.is_remote,
		url: l.url,
		firstSeen: l.first_seen,
		datePosted: l.date_posted,
		batches: JSON.stringify(l.batches),
		term: l.term,
		startYear: l.start_year,
		durationMonths: l.duration_months,
		degrees: JSON.stringify(l.degrees ?? []),
		stipend: l.stipend ?? null,
		skills: JSON.stringify(l.skills ?? []),
		status: l.status,
		closedAt: l.closed_at,
		updatedAt: now,
	};
}

export function fromRow(r: typeof listings.$inferSelect): Listing {
	return {
		id: r.id,
		company: r.company,
		company_slug: r.companySlug,
		title: r.title,
		category: r.category as Listing["category"],
		cities: JSON.parse(r.cities),
		is_remote: r.isRemote,
		url: r.url,
		first_seen: r.firstSeen,
		date_posted: r.datePosted,
		batches: JSON.parse(r.batches),
		term: r.term as Listing["term"],
		start_year: r.startYear,
		duration_months: r.durationMonths,
		degrees: JSON.parse(r.degrees),
		stipend: r.stipend,
		skills: JSON.parse(r.skills),
		status: r.status as Listing["status"],
		closed_at: r.closedAt,
	};
}

export function chunk<T>(items: T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
	return out;
}

const unchanged = (row: Omit<Row, "hidden">, old: typeof listings.$inferSelect) =>
	(Object.keys(row) as (keyof typeof row)[]).every(
		(key) => key === "updatedAt" || row[key] === old[key as keyof typeof old],
	);

export type IngestResult = { total: number; newIds: string[]; changed: number; removed: number };

/** Make the database match the payload. Idempotent: the same payload twice writes nothing the
 *  second time. Rows are written only when they changed, to stay inside D1's free write quota. */
export async function applyIngest(
	db: Db,
	payload: IngestPayload,
	now = new Date().toISOString(),
): Promise<IngestResult> {
	const existing = await db.select().from(listings);
	const byId = new Map(existing.map((r) => [r.id, r]));
	const incoming = new Set(payload.listings.map((l) => l.id));

	if (
		existing.length >= MIN_EXISTING_FOR_GUARD &&
		incoming.size < existing.length * MIN_KEEP_RATIO
	) {
		throw new IngestRefused(
			`payload has ${incoming.size} listings, database has ${existing.length}`,
		);
	}

	const newIds: string[] = [];
	const writes: Omit<Row, "hidden">[] = [];
	for (const l of payload.listings) {
		const row = toRow(l, now);
		const old = byId.get(l.id);
		if (!old) {
			if (l.status === "open") newIds.push(l.id);
			writes.push(row);
		} else if (!unchanged(row, old)) {
			writes.push(row);
		}
	}
	const gone = existing.map((r) => r.id).filter((id) => !incoming.has(id));

	for (const rows of chunk(writes, BATCH)) {
		const [first, ...rest] = rows.map((row) => {
			const { id: _id, ...set } = row;
			return db.insert(listings).values(row).onConflictDoUpdate({ target: listings.id, set });
		});
		if (first) await db.batch([first, ...rest]);
	}
	for (const ids of chunk(gone, DELETE_CHUNK)) {
		await db.delete(listings).where(inArray(listings.id, ids));
	}

	await applyHealth(db, payload.health, now);
	if (payload.history) await saveHistory(db, payload.history);
	await db
		.insert(meta)
		.values({ key: "last_ingest", value: now })
		.onConflictDoUpdate({ target: meta.key, set: { value: now } });

	if (writes.length || gone.length) {
		await db.insert(ingestLog).values({
			at: now,
			listingCount: payload.listings.length,
			newCount: newIds.length,
			changedCount: writes.length - newIds.length,
			removedCount: gone.length,
			newIds: JSON.stringify(newIds),
		});
	}
	const hidden = new Set(existing.filter((r) => r.hidden).map((r) => r.id));
	await saveSnapshot(
		db,
		payload.listings.filter((l) => !hidden.has(l.id)),
	);
	return { total: payload.listings.length, newIds, changed: writes.length, removed: gone.length };
}

async function saveHistory(db: Db, history: NonNullable<IngestPayload["history"]>) {
	const value = JSON.stringify(history);
	// Written only when it changed: most runs add nothing.
	await db
		.insert(meta)
		.values({ key: HISTORY, value })
		.onConflictDoUpdate({ target: meta.key, set: { value }, setWhere: ne(meta.value, value) });
}

/** One company's month by month counts, oldest first. */
export async function readHistory(db: Db, slug: string): Promise<[string, number][]> {
	const [row] = await db.select().from(meta).where(eq(meta.key, HISTORY));
	const months: Record<string, number> = row ? (JSON.parse(row.value)[slug] ?? {}) : {};
	return Object.entries(months).sort(([a], [b]) => a.localeCompare(b));
}

async function applyHealth(db: Db, health: Health[], now: string) {
	const old = new Map((await db.select().from(trackerHealth)).map((r) => [r.companySlug, r]));
	const writes = health.filter((h) => {
		const o = old.get(h.company_slug);
		return (
			!o ||
			o.lastSuccess !== h.last_success ||
			o.consecutiveFailures !== h.consecutive_failures ||
			o.lastError !== h.last_error ||
			o.lastCount !== h.last_count ||
			o.zeroSince !== h.zero_since ||
			o.failureAlerted !== h.failure_alerted
		);
	});
	for (const rows of chunk(writes, BATCH)) {
		const [first, ...rest] = rows.map((h) => {
			const row = {
				companySlug: h.company_slug,
				lastSuccess: h.last_success,
				consecutiveFailures: h.consecutive_failures,
				lastError: h.last_error,
				lastCount: h.last_count,
				zeroSince: h.zero_since,
				failureAlerted: h.failure_alerted,
				updatedAt: now,
			};
			const { companySlug: _slug, ...set } = row;
			return db
				.insert(trackerHealth)
				.values(row)
				.onConflictDoUpdate({ target: trackerHealth.companySlug, set });
		});
		if (first) await db.batch([first, ...rest]);
	}
}

/* What the public pages show, kept ready-made in one `meta` row: a page costs two row reads instead of
 * the whole table. Each isolate also keeps it in memory for a minute. */
const HISTORY = "history";
const SNAPSHOT = "snapshot"; // shortcut: one D1 value holds up to 2 MB (~4,000 listings), then move it to R2
const TTL_MS = 60_000;
const DB_TIMEOUT_MS = 3000;
// The tracker commits this file every 15 minutes; it is public data, same shape we ingest.
const PUBLIC_COPY =
	"https://raw.githubusercontent.com/Sarthzk/internship-tracker/main/data/site.json";

export type Published = { listings: Listing[]; at: string | null; source: "d1" | "public-copy" };

// Only finished values are kept: a Worker must not await another request's pending I/O.
const cached = new WeakMap<object, { until: number; value: Published }>();
export const forgetListings = (db: Db) => void cached.delete(db.$client);

const newestFirst = (all: Listing[]) =>
	all.sort((a, b) => b.first_seen.localeCompare(a.first_seen) || a.id.localeCompare(b.id));

async function saveSnapshot(db: Db, visible: Listing[]) {
	const value = JSON.stringify(newestFirst(visible));
	await db
		.insert(meta)
		.values({ key: SNAPSHOT, value })
		.onConflictDoUpdate({ target: meta.key, set: { value } });
	forgetListings(db);
}

/** Rebuild the public copy from the table, e.g. after an admin hides a listing. */
export async function refreshSnapshot(db: Db) {
	const rows = await db.select().from(listings).where(eq(listings.hidden, false));
	await saveSnapshot(db, rows.map(fromRow));
}

async function fromDb(db: Db): Promise<Published> {
	const rows = await db
		.select()
		.from(meta)
		.where(inArray(meta.key, [SNAPSHOT, "last_ingest"]));
	const get = (key: string) => rows.find((r) => r.key === key)?.value ?? null;
	const snapshot = get(SNAPSHOT);
	const at = get("last_ingest");
	if (snapshot) return { listings: JSON.parse(snapshot), at, source: "d1" };
	// Before the first ingest that writes a snapshot.
	const all = await db.select().from(listings).where(eq(listings.hidden, false));
	return { listings: newestFirst(all.map(fromRow)), at, source: "d1" };
}

async function fromPublicCopy(): Promise<Published> {
	const res = await fetch(PUBLIC_COPY, {
		cf: { cacheTtl: 300 },
		signal: AbortSignal.timeout(DB_TIMEOUT_MS),
	});
	if (!res.ok) throw new Error(`public copy: HTTP ${res.status}`);
	const all = z.array(listingSchema).parse(await res.json());
	return { listings: newestFirst(all), at: null, source: "public-copy" };
}

function withTimeout<T>(work: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout>;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error("D1 timed out")), DB_TIMEOUT_MS);
	});
	return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/** Listings for the public pages. Falls back from D1 to the public copy in git (which cannot know what
 *  an admin hid), then to the last copy this isolate had, so a database outage does not take the site down. */
export async function readPublished(db: Db): Promise<Published> {
	const hit = cached.get(db.$client);
	if (hit && Date.now() < hit.until) return hit.value;
	let value: Published;
	try {
		value = await withTimeout(fromDb(db));
	} catch (error) {
		console.error(JSON.stringify({ event: "listings_db_failed", error: String(error) }));
		try {
			value = await fromPublicCopy();
		} catch (copyError) {
			if (!hit) throw copyError;
			value = hit.value;
		}
	}
	cached.set(db.$client, { until: Date.now() + TTL_MS, value });
	return value;
}

export const readListings = async (db: Db) => (await readPublished(db)).listings;
