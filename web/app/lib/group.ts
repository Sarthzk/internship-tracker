type Posting = { company_slug: string; title: string; cities: string[]; url: string };

/** Companies often post one role several times. One card, with every official link kept. */
export function groupPostings<T extends Posting & { id: string }>(items: T[]) {
	const groups = new Map<string, T[]>();
	for (const item of items) {
		const key = JSON.stringify([
			item.company_slug,
			item.title.trim().toLowerCase(),
			[...item.cities].sort(),
		]);
		const same = groups.get(key);
		if (same) same.push(item);
		else groups.set(key, [item]);
	}
	return [...groups.values()].map((same) => ({
		...same[0],
		ids: same.map((i) => i.id),
		others: same.slice(1).map((i) => i.url),
	}));
}
