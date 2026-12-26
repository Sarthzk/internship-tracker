import { CATEGORIES, type Listing } from "./listing";

export type Bar = { label: string; value: number };

const top = (counts: Map<string, number>, n: number): Bar[] =>
	[...counts]
		.map(([label, value]) => ({ label, value }))
		.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
		.slice(0, n);

/** Numbers for the public stats page. Pure so it is easy to test. `weeks` stays within the 30 days closed listings are kept. */
export function buildStats(all: Listing[], now: number, weeks = 4) {
	const open = all.filter((l) => l.status === "open");
	const byCategory = new Map<string, number>();
	const byCity = new Map<string, number>();
	for (const l of open) {
		byCategory.set(l.category, (byCategory.get(l.category) ?? 0) + 1);
		for (const c of l.cities) byCity.set(c, (byCity.get(c) ?? 0) + 1);
	}
	const week = 7 * 24 * 3600 * 1000;
	const perWeek: Bar[] = [];
	for (let i = weeks - 1; i >= 0; i--) {
		const end = now - i * week;
		const start = end - week;
		const n = all.filter((l) => {
			const t = Date.parse(l.first_seen);
			return t > start && t <= end;
		}).length;
		perWeek.push({
			label: i === 0 ? "This week" : `${i} ${i === 1 ? "week" : "weeks"} ago`,
			value: n,
		});
	}
	return {
		open: open.length,
		companies: new Set(open.map((l) => l.company_slug)).size,
		byCategory: top(byCategory, CATEGORIES.length),
		byCity: top(byCity, 8),
		perWeek,
	};
}
