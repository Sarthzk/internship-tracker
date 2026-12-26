import { ChevronDown, X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { Link } from "react-router";
import {
	CATEGORY_LABEL,
	type Facet,
	type FacetCount,
	type Filters,
	PAGE,
	POSTED_LABEL,
	type Posted,
	TECH,
	TERM_LABEL,
	toggle,
	toSearch,
} from "~/lib/filters";

export type FacetData = Record<Facet, FacetCount[]>;

const TITLES: Record<Facet, string> = { category: "Role", city: "City", term: "Term" };
const SORTS = { new: "Newest", company: "Company A to Z", match: "Best match" } as const;

function label(facet: Facet, value: string): string {
	if (facet === "category") return CATEGORY_LABEL[value] ?? value;
	if (facet === "term") return TERM_LABEL[value] ?? value;
	return value;
}

function Option({
	to,
	on,
	children,
	close,
}: {
	to: Filters;
	on: boolean;
	children: ReactNode;
	/** Pick-one lists close on choosing; multi-select lists stay open. */
	close?: boolean;
}) {
	return (
		<li>
			<Link
				to={toSearch(to) || "."}
				preventScrollReset
				aria-current={on}
				onClick={(e) => close && e.currentTarget.closest("details")?.removeAttribute("open")}
			>
				{children}
			</Link>
		</li>
	);
}

/** One row of dropdowns and the chips for what is active. All state is in the URL. */
export function FilterBar({
	filters,
	facets,
	ranked,
}: {
	filters: Filters;
	facets: FacetData;
	/** Whether there is a profile to order by. */
	ranked: boolean;
}) {
	const row = useRef<HTMLDivElement>(null);
	// <details> has no "click elsewhere" or Esc of its own.
	useEffect(() => {
		const close = (keep: Node | null) => {
			for (const d of row.current?.querySelectorAll("details[open]") ?? [])
				if (!keep || !d.contains(keep)) d.removeAttribute("open");
		};
		const down = (e: PointerEvent) => close(e.target as Node);
		const key = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			row.current?.querySelector<HTMLElement>("details[open] summary")?.focus();
			close(null);
		};
		document.addEventListener("pointerdown", down);
		document.addEventListener("keydown", key);
		return () => {
			document.removeEventListener("pointerdown", down);
			document.removeEventListener("keydown", key);
		};
	}, []);

	const menu = (title: string, active: boolean, options: ReactNode) => (
		<details className="drop" name="filter" data-active={active}>
			<summary>
				{title}
				<ChevronDown size={14} aria-hidden="true" />
			</summary>
			<ul>{options}</ul>
		</details>
	);
	// "Tech only" has its own switch, so it is not repeated as a count or a chip.
	const chosen = (f: Facet) => filters[f].filter((v) => v !== TECH);
	const chips: { text: string; to: Filters }[] = [
		...(filters.q ? [{ text: `"${filters.q}"`, to: { ...filters, q: "", limit: PAGE } }] : []),
		...(Object.keys(TITLES) as Facet[]).flatMap((f) =>
			chosen(f).map((v) => ({ text: label(f, v), to: toggle(filters, f, v) })),
		),
		...(filters.posted
			? [{ text: POSTED_LABEL[filters.posted], to: { ...filters, posted: null, limit: PAGE } }]
			: []),
	];
	return (
		<>
			<div className="drops" ref={row}>
				<nav className="segmented" aria-label="Field">
					{[false, true].map((tech) => (
						<Link
							key={String(tech)}
							to={toSearch({ ...filters, category: tech ? [TECH] : [], limit: PAGE }) || "."}
							preventScrollReset
							aria-current={tech ? filters.category[0] === TECH : !filters.category.length}
						>
							{tech ? "Tech only" : "All fields"}
						</Link>
					))}
				</nav>
				{(Object.keys(TITLES) as Facet[]).map((f) => (
					<div key={f} style={{ display: "contents" }}>
						{facets[f].length
							? menu(
									chosen(f).length ? `${TITLES[f]} (${chosen(f).length})` : TITLES[f],
									chosen(f).length > 0,
									facets[f].map(({ value, count }) => (
										<Option
											key={value}
											to={toggle(filters, f, value)}
											on={filters[f].includes(value)}
										>
											<span>{label(f, value)}</span>
											<span className="count">{count}</span>
										</Option>
									)),
								)
							: null}
					</div>
				))}
				{menu(
					"Posted",
					Boolean(filters.posted),
					(Object.keys(POSTED_LABEL) as Posted[]).map((p) => (
						<Option
							key={p}
							close
							on={filters.posted === p}
							to={{ ...filters, posted: filters.posted === p ? null : p, limit: PAGE }}
						>
							{POSTED_LABEL[p]}
						</Option>
					)),
				)}
				{menu(
					`Sort: ${SORTS[filters.sort]}`,
					false,
					(Object.keys(SORTS) as Filters["sort"][])
						.filter((s) => ranked || s !== "match")
						.map((s) => (
							<Option key={s} close on={filters.sort === s} to={{ ...filters, sort: s }}>
								{SORTS[s]}
							</Option>
						)),
				)}
			</div>
			{chips.length ? (
				<div className="active-filters">
					{chips.map(({ text, to }) => (
						<Link
							key={text}
							className="chip"
							to={toSearch(to) || "."}
							preventScrollReset
							aria-label={`Remove filter ${text}`}
						>
							{text}
							<X size={14} aria-hidden="true" />
						</Link>
					))}
					<Link className="chip" to="." preventScrollReset>
						Clear all
					</Link>
				</div>
			) : null}
		</>
	);
}
