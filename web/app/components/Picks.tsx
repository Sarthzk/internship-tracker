export function Picks({
	legend,
	name,
	options,
	label,
	selected,
}: {
	legend: string;
	name: string;
	options: readonly string[];
	label: (v: string) => string;
	selected?: readonly string[];
}) {
	return (
		<fieldset className="picks">
			<legend>{legend}</legend>
			<div className="pick-row">
				{options.map((o) => (
					<label className="pick" key={o}>
						<input type="checkbox" name={name} value={o} defaultChecked={selected?.includes(o)} />
						<span>{label(o)}</span>
					</label>
				))}
			</div>
		</fieldset>
	);
}
