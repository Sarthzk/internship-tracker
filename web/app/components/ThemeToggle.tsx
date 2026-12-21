import { flushSync } from "react-dom";

type Theme = "light" | "dark";

function apply(next: Theme) {
	document.documentElement.dataset.theme = next;
	try {
		localStorage.setItem("theme", next);
	} catch {
		// Private mode: the choice just lasts for this visit.
	}
}

export function ThemeToggle() {
	function toggle(e: React.MouseEvent<HTMLButtonElement>) {
		const root = document.documentElement;
		const next: Theme = root.dataset.theme === "dark" ? "light" : "dark";
		const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		if (reduce || !document.startViewTransition) return apply(next);
		// The new theme grows out of the button as a circle.
		const r = e.currentTarget.getBoundingClientRect();
		root.style.setProperty("--tx", `${r.left + r.width / 2}px`);
		root.style.setProperty("--ty", `${r.top + r.height / 2}px`);
		document.startViewTransition(() => flushSync(() => apply(next)));
	}
	return (
		<button
			type="button"
			className="btn btn-sm btn-keep theme-toggle"
			onClick={toggle}
			aria-label="Switch between light and dark theme"
		>
			<svg
				viewBox="0 0 24 24"
				width="16"
				height="16"
				fill="none"
				stroke="currentColor"
				strokeWidth="2"
				strokeLinecap="round"
				strokeLinejoin="round"
				aria-hidden="true"
				className="icon-sun"
			>
				<circle cx="12" cy="12" r="4" />
				<path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
			</svg>
			<svg
				viewBox="0 0 24 24"
				width="16"
				height="16"
				fill="none"
				stroke="currentColor"
				strokeWidth="2"
				strokeLinecap="round"
				strokeLinejoin="round"
				aria-hidden="true"
				className="icon-moon"
			>
				<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
			</svg>
		</button>
	);
}
