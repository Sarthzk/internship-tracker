import { SlidersHorizontal, X } from "lucide-react";
import { useRef } from "react";
import type { Filters } from "~/lib/filters";
import { type FacetData, FilterPanel } from "./FilterPanel";

/** Mobile filters: a native <dialog> (focus trap, Esc, backdrop for free). */
export function FilterSheet({
	filters,
	facets,
	total,
}: {
	filters: Filters;
	facets: FacetData;
	total: number;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	return (
		<>
			<button type="button" className="btn only-small" onClick={() => ref.current?.showModal()}>
				<SlidersHorizontal size={16} aria-hidden="true" />
				Filters
			</button>
			{/* biome-ignore lint/a11y/useKeyWithClickEvents: tapping the backdrop is a pointer shortcut; keyboard users close with Esc or the button (native dialog) */}
			<dialog
				ref={ref}
				className="sheet"
				aria-labelledby="sheet-title"
				onClick={(e) => e.target === ref.current && ref.current?.close()}
			>
				<div className="sheet-head">
					<h2 id="sheet-title">Filters</h2>
					<button
						type="button"
						className="btn btn-sm"
						onClick={() => ref.current?.close()}
						aria-label="Close filters"
					>
						<X size={16} aria-hidden="true" />
					</button>
				</div>
				<div className="sheet-body">
					<FilterPanel filters={filters} facets={facets} />
				</div>
				<div className="sheet-foot">
					<button
						type="button"
						className="btn btn-primary"
						style={{ width: "100%" }}
						onClick={() => ref.current?.close()}
					>
						Show {total} {total === 1 ? "internship" : "internships"}
					</button>
				</div>
			</dialog>
		</>
	);
}
