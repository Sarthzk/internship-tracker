import type { Route } from "./+types/home";

export function meta(_: Route.MetaArgs) {
	return [
		{ title: "Internship Tracker" },
		{
			name: "description",
			content: "New tech internships in India, found on official career sites every 15 minutes.",
		},
	];
}

export default function Home() {
	return (
		<main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-3 p-6">
			<h1 className="text-3xl font-semibold tracking-tight">Internship Tracker</h1>
			<p className="text-gray-600 dark:text-gray-400">
				Tech internships in India, straight from official career pages. The site is being built.
			</p>
		</main>
	);
}
