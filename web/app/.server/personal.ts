import { and, desc, eq, sql } from "drizzle-orm";
import type { SQLiteUpdateSetSource } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import { CITY_NAMES } from "~/lib/cities";
import { CATEGORIES } from "~/lib/listing";
import type { Db } from "./db";
import { APPLICATION_STATUSES, application, bookmark, listings, profile } from "./schema";

const snapshot = async (db: Db, listingId: string) => {
	const [l] = await db
		.select({
			id: listings.id,
			company: listings.company,
			title: listings.title,
			url: listings.url,
		})
		.from(listings)
		.where(eq(listings.id, listingId));
	return l ?? null;
};

export async function toggleBookmark(db: Db, userId: string, listingId: string): Promise<boolean> {
	const existing = await db
		.select()
		.from(bookmark)
		.where(and(eq(bookmark.userId, userId), eq(bookmark.listingId, listingId)));
	if (existing.length) {
		await db
			.delete(bookmark)
			.where(and(eq(bookmark.userId, userId), eq(bookmark.listingId, listingId)));
		return false;
	}
	const l = await snapshot(db, listingId);
	if (!l) return false;
	await db.insert(bookmark).values({
		userId,
		listingId,
		company: l.company,
		title: l.title,
		url: l.url,
		createdAt: new Date(),
	});
	return true;
}

export const listBookmarks = (db: Db, userId: string) =>
	db.select().from(bookmark).where(eq(bookmark.userId, userId)).orderBy(desc(bookmark.createdAt));

export const statusSchema = z.enum(APPLICATION_STATUSES);

/** Start tracking a listing (status "saved"), or do nothing if it is already tracked. */
export async function trackListing(db: Db, userId: string, listingId: string): Promise<void> {
	const l = await snapshot(db, listingId);
	if (!l) return;
	const now = new Date();
	await db
		.insert(application)
		.values({
			id: crypto.randomUUID(),
			userId,
			listingId,
			company: l.company,
			title: l.title,
			url: l.url,
			createdAt: now,
			updatedAt: now,
		})
		.onConflictDoNothing();
}

export async function updateApplication(
	db: Db,
	userId: string,
	id: string,
	patch: { status?: string; notes?: string },
): Promise<boolean> {
	const set: SQLiteUpdateSetSource<typeof application> = {
		updatedAt: new Date(),
	};
	if (patch.status !== undefined) {
		set.status = statusSchema.parse(patch.status);
		// Choosing "applied" again must not move the date the student first applied.
		if (set.status === "applied")
			set.appliedAt = sql`coalesce(${application.appliedAt}, ${Date.now()})`;
	}
	if (patch.notes !== undefined) set.notes = z.string().max(2000).parse(patch.notes);
	const res = await db
		.update(application)
		.set(set)
		.where(and(eq(application.id, id), eq(application.userId, userId)))
		.returning({ id: application.id });
	return res.length > 0;
}

export async function removeApplication(db: Db, userId: string, id: string): Promise<void> {
	await db.delete(application).where(and(eq(application.id, id), eq(application.userId, userId)));
}

export const listApplications = (db: Db, userId: string) =>
	db
		.select()
		.from(application)
		.where(eq(application.userId, userId))
		.orderBy(desc(application.updatedAt));

export const profileSchema = z.object({
	gradYear: z.coerce.number().int().min(2020).max(2035).nullable().catch(null),
	college: z.string().trim().max(120).nullable(),
	degree: z.string().trim().max(80).nullable(),
	cities: z.array(z.string().max(40)).max(CITY_NAMES.length + 10),
	categories: z.array(z.string().max(30)).max(CATEGORIES.length),
});
export type ProfileInput = z.infer<typeof profileSchema>;

export async function saveProfile(db: Db, userId: string, input: ProfileInput): Promise<void> {
	const v = {
		gradYear: input.gradYear,
		college: input.college,
		degree: input.degree,
		cities: JSON.stringify(input.cities),
		categories: JSON.stringify(input.categories),
		updatedAt: new Date(),
	};
	await db
		.insert(profile)
		.values({ userId, ...v })
		.onConflictDoUpdate({ target: profile.userId, set: v });
}

export async function getProfile(db: Db, userId: string): Promise<ProfileInput | null> {
	const [p] = await db.select().from(profile).where(eq(profile.userId, userId));
	if (!p) return null;
	return {
		gradYear: p.gradYear,
		college: p.college,
		degree: p.degree,
		cities: JSON.parse(p.cities),
		categories: JSON.parse(p.categories),
	};
}
