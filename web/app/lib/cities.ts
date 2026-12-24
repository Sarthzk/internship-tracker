/** City names as the listings spell them (tracker/derive.py), so a profile matches them exactly. */
const CITIES: Record<string, string[]> = {
	Bengaluru: ["bangalore", "blr"],
	Hyderabad: ["secunderabad"],
	Pune: [],
	Mumbai: ["navi mumbai", "thane", "bombay"],
	Gurugram: ["gurgaon"],
	Noida: ["greater noida"],
	Delhi: ["new delhi", "delhi ncr"],
	Chennai: ["madras"],
	Kolkata: ["calcutta"],
	Ahmedabad: [],
	Kochi: ["cochin"],
	Thiruvananthapuram: ["trivandrum"],
	Jaipur: [],
	Indore: [],
	Chandigarh: ["mohali"],
	Coimbatore: [],
	Mysuru: ["mysore"],
	Remote: ["wfh", "work from home"],
};

const BY_NAME = new Map(
	Object.entries(CITIES).flatMap(([city, others]) =>
		[city.toLowerCase(), ...others].map((name) => [name, city] as const),
	),
);

export const CITY_NAMES = Object.keys(CITIES);

export const canonicalCity = (typed: string): string | null =>
	BY_NAME.get(typed.trim().toLowerCase().replace(/\s+/g, " ")) ?? null;
