/** "3 hours ago" style label; computed on the server so the page and its hydration agree. */
export function timeAgo(iso: string, now: number): string {
	const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
	if (seconds < 90) return "just now";
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return `${minutes} min ago`;
	const hours = Math.round(minutes / 60);
	if (hours < 24) return `${hours} h ago`;
	const days = Math.round(hours / 24);
	if (days < 60) return `${days} ${days === 1 ? "day" : "days"} ago`;
	return `${Math.round(days / 30)} months ago`;
}

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Lists are sorted by when we found a role, so that is the age shown first. */
export function ages(l: { first_seen: string; date_posted: string | null }, now: number) {
	const older =
		l.date_posted && Date.parse(l.first_seen) - Date.parse(l.date_posted) > 7 * 86_400_000;
	return {
		posted: `Found ${timeAgo(l.first_seen, now)}`,
		companyDate: older ? `Posted ${day.format(Date.parse(l.date_posted as string))}` : null,
	};
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const MONTH = new Intl.DateTimeFormat("en-IN", {
	month: "short",
	year: "numeric",
	timeZone: "UTC",
});
/** "2026-12" -> "Dec 2026" */
export const monthName = (key: string) => MONTH.format(new Date(`${key}-01T00:00:00Z`));
