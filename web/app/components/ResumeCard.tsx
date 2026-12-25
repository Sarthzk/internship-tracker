import { type ChangeEvent, useState } from "react";
import { useFetcher } from "react-router";
import { pdfText } from "~/lib/pdf.client";

export function ResumeCard({ saved, max }: { saved: string; max: number }) {
	const save = useFetcher<{ ok: boolean }>();
	const [text, setText] = useState(saved);
	const [problem, setProblem] = useState("");
	const pick = async (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file) return;
		setProblem("");
		try {
			const read = await pdfText(file);
			if (read.trim()) setText(read.slice(0, max));
			else setProblem("We found no text in that PDF. Paste your resume instead.");
		} catch {
			setProblem("We could not read that PDF. Paste your resume instead.");
		}
	};
	return (
		<section className="panel" id="resume" aria-labelledby="resume-h">
			<h2 id="resume-h">Resume</h2>
			<p className="notice">
				Used to prepare applications. We keep the text only, and remove email addresses, phone
				numbers and links when you save.
			</p>
			<save.Form method="post" action="/api/me" className="stack form">
				<input type="hidden" name="intent" value="resume" />
				<label>
					Pick a PDF
					<input type="file" accept="application/pdf" onChange={pick} />
				</label>
				<label>
					Or paste it here
					<textarea
						className="box"
						name="text"
						rows={10}
						maxLength={max}
						value={text}
						onChange={(e) => setText(e.target.value)}
					/>
				</label>
				<div className="save-row">
					<button type="submit" className="btn btn-primary" disabled={save.state !== "idle"}>
						Save resume
					</button>
					<p className="notice" role="status">
						{problem ||
							(save.data && save.state === "idle"
								? save.data.ok
									? text.trim()
										? "Saved"
										: "Deleted"
									: "That is too short to be a resume."
								: "")}
					</p>
				</div>
				<p className="notice">To delete it, clear the box and save.</p>
			</save.Form>
		</section>
	);
}
