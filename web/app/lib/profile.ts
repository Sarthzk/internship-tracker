import type { CATEGORIES } from "./listing";

type Profile = {
	gradYear: number | null;
	college: string | null;
	degree: string | null;
	cities: string[];
	categories: string[];
};

const SHORT: Record<(typeof CATEGORIES)[number], string> = {
	swe: "Software",
	data_ml: "Data",
	quant: "Quant",
	hardware: "Hardware",
	product: "Product",
	core: "Core engineering",
	other: "Role not stated",
	finance: "Finance",
	hr: "HR",
	marketing: "Marketing",
	business: "Business",
	non_tech: "Other fields",
};

const list = (items: string[], last: "and" | "or") =>
	items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${last} ${items.at(-1)}`;

export const PROFILE_PARTS = 5;

export const profileParts = (p: Profile | null): number =>
	p
		? [p.gradYear, p.college, p.degree, p.cities.length, p.categories.length].filter(Boolean).length
		: 0;

/** What the alerts will send, in the same terms as `matches` in .server/alerts.ts. */
export function alertSummary(p: Profile, dailyLimit: number): string {
	const roles = p.categories.map((c) => SHORT[c as keyof typeof SHORT] ?? c);
	const cities = p.cities.filter((c) => c !== "Remote");
	const remote = cities.length < p.cities.length;
	const where = cities.length
		? `in ${list(remote ? [...cities, "remote"] : cities, "or")}`
		: remote
			? "that are remote"
			: "anywhere in India";
	return `${roles.length ? list(roles, "and") : "All"} roles ${where}, up to ${dailyLimit} a day.`;
}
