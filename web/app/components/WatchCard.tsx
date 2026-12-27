import { Link, useFetcher } from "react-router";
import type { TestResult } from "~/.server/watch";

const SAID: Record<TestResult, string> = {
	sent: "Sent. Check Telegram.",
	connect: "Connect Telegram under Sign-in methods first.",
	start: "The bot cannot message you. Open it in Telegram, press Start or Unblock, then try again.",
	later: "Telegram did not answer. Try again in a minute.",
};

type Props = {
	companies: { slug: string; company: string }[];
	/** False once a pass has ended: the choices are kept, the alerts pause. */
	active: boolean;
	/** Telegram is connected and alerts are switched on. */
	reachable: boolean;
	botUrl: string | null;
};

export function WatchCard({ companies, active, reachable, botUrl }: Props) {
	const test = useFetcher<{ test: TestResult }>();
	return (
		<section className="panel" id="watch" aria-labelledby="watch-h">
			<h2 id="watch-h">Company watch</h2>
			<p className="notice">
				{!active
					? "Paused: company watch is part of the pass. Your choices are kept."
					: reachable
						? "You get a Telegram message for every new role at these companies."
						: "Connect Telegram and switch on Telegram alerts to get messages for these."}
			</p>
			{companies.length ? (
				<ul className="watch-list">
					{companies.map((c) => (
						<li key={c.slug}>
							<Link to={`/c/${c.slug}`}>{c.company}</Link>
							<Unwatch {...c} />
						</li>
					))}
				</ul>
			) : null}
			{active ? (
				<>
					<p className="notice">
						<Link to="/companies">Choose companies</Link> ({companies.length} of 20)
					</p>
					<test.Form method="post" action="/api/me">
						<input type="hidden" name="intent" value="test" />
						<button type="submit" className="btn" disabled={test.state !== "idle"}>
							Send me a test message
						</button>
					</test.Form>
					{test.data ? (
						<p className="notice" role="status">
							{SAID[test.data.test]}{" "}
							{test.data.test === "start" && botUrl ? (
								<a href={botUrl} target="_blank" rel="noopener noreferrer">
									Open the bot
								</a>
							) : null}
						</p>
					) : null}
				</>
			) : null}
		</section>
	);
}

function Unwatch({ slug, company }: { slug: string; company: string }) {
	const f = useFetcher();
	return (
		<f.Form method="post" action="/api/me">
			<input type="hidden" name="intent" value="watch" />
			<input type="hidden" name="slug" value={slug} />
			<input type="hidden" name="on" value="0" />
			<button type="submit" className="btn btn-sm" disabled={f.state !== "idle"}>
				Remove<span className="visually-hidden"> {company}</span>
			</button>
		</f.Form>
	);
}
