/** What each account may use. Every limit lives here; a paid pass will raise them. */
export function limits(user: { role: string }): { kits: number; windowHours: number | null } {
	// windowHours null: the count is for the life of the account.
	return user.role === "admin" ? { kits: 10, windowHours: 24 } : { kits: 2, windowHours: null };
}

/** All students together, per day: the AI service's free plan allows about 100 requests. */
export const KITS_PER_DAY = 80;
