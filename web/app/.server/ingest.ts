import { eq, inArray } from "drizzle-orm";
import type { Health, IngestPayload, Listing } from "~/lib/listing";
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
		status: r.status as Listing["status"],
		closed_at: r.closedAt,
	};
}

function chunk<T>(items: T[], size: number): T[][] {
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
	return { total: payload.listings.length, newIds, changed: writes.length, removed: gone.length };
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

/** Public listings: everything not hidden by an admin, newest first. */
export async function readListings(db: Db): Promise<Listing[]> {
	const rows = await db.select().from(listings);
	return rows
		.filter((r) => !r.hidden)
		.sort((a, b) => b.firstSeen.localeCompare(a.firstSeen) || a.id.localeCompare(b.id))
		.map(fromRow);
}

/** When the tracker last delivered data (even a quiet run), for "updated 12 min ago". */
export async function lastIngestAt(db: Db): Promise<string | null> {
	const [row] = await db.select().from(meta).where(eq(meta.key, "last_ingest"));
	return row?.value ?? null;
}
