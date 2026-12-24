import { Link } from "react-router";
import { GITHUB_URL, SITE_NAME, TELEGRAM_URL } from "~/lib/site";
import { ThemeToggle } from "./ThemeToggle";

/** `user` is undefined when nothing loaded it (an unknown address), so neither state is claimed. */
export function Header({ user }: { user?: { name: string } | null }) {
	return (
		<header className="topbar">
			<div className="container topbar-inner">
				<Link to="/" className="wordmark">
					{SITE_NAME}
				</Link>
				<nav className="nav" aria-label="Main">
					<ThemeToggle />
					<a className="btn btn-sm" href={GITHUB_URL} rel="noopener noreferrer">
						GitHub
					</a>
					{/* On a phone a signed-in header has no room for this: alerts live in the account page. */}
					<Link className={user ? "btn btn-sm" : "btn btn-sm btn-keep"} to="/alerts">
						Personal alerts
					</Link>
					{user ? (
						<Link className="btn btn-sm btn-keep" to="/saved">
							Saved
						</Link>
					) : null}
					{user ? (
						<Link className="btn btn-sm btn-primary" to="/account">
							{user.name.split(" ")[0] || "Account"}
						</Link>
					) : user === null ? (
						<Link className="btn btn-sm btn-primary" to="/login">
							Sign in
						</Link>
					) : null}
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
					<li>
						<Link to="/stats">Stats</Link>
					</li>
					<li>
						<Link to="/privacy">Privacy</Link>
					</li>
					<li>
						<Link to="/terms">Terms</Link>
					</li>
				</ul>
			</div>
		</footer>
	);
}
