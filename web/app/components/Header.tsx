import { Link } from "react-router";
import { GITHUB_URL, SITE_NAME, TELEGRAM_URL } from "~/lib/site";

export function Header() {
	return (
		<header className="topbar">
			<div className="container topbar-inner">
				<Link to="/" className="wordmark">
					{SITE_NAME}
				</Link>
				<nav className="nav" aria-label="Main">
					<a className="btn btn-sm" href={GITHUB_URL} rel="noopener noreferrer">
						GitHub
					</a>
					<a className="btn btn-sm btn-primary" href={TELEGRAM_URL} rel="noopener noreferrer">
						Telegram alerts
					</a>
				</nav>
			</div>
		</header>
	);
}

export function Footer() {
	return (
		<footer className="footer">
			<div className="container footer-inner">
				<p>
					Every listing links to the official company page. We never ask for your password or
					payment to apply.
				</p>
				<ul>
					<li>
						<a href={TELEGRAM_URL} rel="noopener noreferrer">
							Telegram channel
						</a>
					</li>
					<li>
						<a href={GITHUB_URL} rel="noopener noreferrer">
							Source on GitHub
						</a>
					</li>
				</ul>
			</div>
		</footer>
	);
}
