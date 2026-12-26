import { eq } from "drizzle-orm";
import type { Db } from "./db";
import { passInterest } from "./schema";

/** "Tell me when it opens": one row per student, however often they press. */
export const askForPass = (db: Db, userId: string) =>
	db.insert(passInterest).values({ userId, createdAt: new Date() }).onConflictDoNothing();

export async function wantsPass(db: Db, userId: string): Promise<boolean> {
	const rows = await db.select().from(passInterest).where(eq(passInterest.userId, userId));
	return rows.length > 0;
}
