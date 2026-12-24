import type { Listing } from "./listing";

/** What a profile says about the roles someone wants. Plain rules, nothing learned or guessed. */
export type Wanted = {
	gradYear: number | null;
	degree: string | null;
	cities: string[];
	categories: string[];
};

const LEVEL: Record<string, "UG" | "PG" | "MBA"> = {
	"B.Tech/B.E.": "UG",
	"BCA/B.Sc": "UG",
	"M.Tech/M.E.": "PG",
	MCA: "PG",
	MBA: "MBA",
};

export const canMatch = (w: Wanted) =>
	Boolean(w.gradYear || w.cities.length || w.categories.length || LEVEL[w.degree ?? ""]);

/** Higher is better. A role that names other batches or degrees drops; one that names none is
 *  left alone, because we do not know. */
export function match(l: Listing, w: Wanted): { score: number; why: string[] } {
	let score = 0;
	const why: string[] = [];
	const add = (points: number, reason: string) => {
		score += points;
		why.push(reason);
	};
	if (w.categories.includes(l.category)) add(3, "Your role type");
	if (l.cities.some((c) => c !== "Remote" && w.cities.includes(c))) add(3, "Your city");
	else if (l.is_remote && w.cities.includes("Remote")) add(3, "Remote");
	if (w.gradYear && l.batches.length) {
		if (l.batches.includes(w.gradYear)) add(2, "Your batch");
		else score -= 5;
	}
	const level = LEVEL[w.degree ?? ""];
	if (level && l.degrees?.length) {
		if (l.degrees.includes(level)) add(1, "Your degree");
		else score -= 3;
	}
	return { score, why };
}
