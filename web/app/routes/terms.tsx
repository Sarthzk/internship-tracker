export function meta() {
	return [{ title: "Terms | Internship Tracker" }];
}

export default function Terms() {
	return (
		<main className="container page narrow">
			<div className="page-head">
				<h1>Terms</h1>
			</div>
			<div className="prose">
				<p>
					Internship Tracker is a free listing service. Every listing links to the company's
					official page, and you apply there, not here.
				</p>
				<p>
					Listings are collected automatically and may be late, wrong or already closed. Check the
					official page before you rely on one. We do not guarantee any interview or offer, and we
					are not affiliated with the companies listed.
				</p>
				<p>
					Do not misuse the service: no automated scraping that harms it, and no attempts to break
					into accounts.
				</p>
			</div>
		</main>
	);
}
