import type { Listing } from "./listing";

/** Every company with a listing (open or recently closed), A to Z, with its open count. */
export function listCompanies(all: Listing[]) {
	const bySlug = new Map<string, { slug: string; name: string; open: number }>();
	for (const l of all) {
		const c = bySlug.get(l.company_slug) ?? { slug: l.company_slug, name: l.company, open: 0 };
		if (l.status === "open") c.open++;
		bySlug.set(l.company_slug, c);
	}
	return [...bySlug.values()].sort((a, b) => a.name.localeCompare(b.name));
}
