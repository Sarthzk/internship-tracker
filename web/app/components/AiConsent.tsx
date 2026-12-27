/** The box a student ticks before their resume first goes to an AI service. */
export function AiConsent({
	ai,
	what,
}: {
	ai: { ids: string; names: string; many: boolean };
	what: string;
}) {
	return (
		<label className="tick">
			<input type="checkbox" name="agree" required />
			<input type="hidden" name="ai" value={ai.ids} />
			<span>
				Send my resume text, degree, graduation year and this description to {ai.names},{" "}
				{ai.many ? "AI services" : "an AI service"}, to write {what}.
			</span>
		</label>
	);
}
