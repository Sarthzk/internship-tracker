import type { Bar } from "~/lib/stats";

/** Horizontal bars as a real list: the numbers are text, so screen readers and copy work. */
export function BarList({ title, bars }: { title: string; bars: Bar[] }) {
	const max = Math.max(1, ...bars.map((b) => b.value));
	return (
		<section className="chart" aria-label={title}>
			<h2>{title}</h2>
			<ul>
				{bars.map((b) => (
					<li key={b.label}>
						<span className="chart-label">{b.label}</span>
						<span className="chart-track" aria-hidden="true">
							<span className="chart-fill" style={{ width: `${(b.value / max) * 100}%` }} />
						</span>
						<span className="chart-value">{b.value}</span>
					</li>
				))}
			</ul>
		</section>
	);
}
