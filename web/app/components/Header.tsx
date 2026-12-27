import { Bell, Bookmark, Briefcase, Building2 } from "lucide-react";
import { Link, NavLink, useLocation } from "react-router";
import { GITHUB_URL, ROASTIFY_URL, SITE_NAME, TELEGRAM_URL } from "~/lib/site";
import { ThemeToggle } from "./ThemeToggle";

type User = { name: string; role: string };

/** The account menu uses the browser's popover: outside clicks and Escape close it for free. */
function UserMenu({ user }: { user: User }) {
	// A new key on every navigation gives a fresh, closed menu.
	const navigated = useLocation().key;
	const signOut = async () => {
		const { authClient } = await import("~/lib/auth-client"); // not needed until now
		await authClient.signOut();
		window.location.assign("/");
	};
	return (
		<>
			<button type="button" className="avatar" popoverTarget="user-menu" aria-label="Account menu">
				{(user.name.trim()[0] ?? "?").toUpperCase()}
			</button>
			<div id="user-menu" className="menu" popover="auto" key={navigated}>
				<p className="menu-name">{user.name}</p>
				<Link to="/account">Account</Link>
				{user.role === "admin" ? <Link to="/admin">Admin</Link> : null}
				<button type="button" onClick={signOut}>
					Sign out
				</button>
			</div>
		</>
	);
}

/** The logo: a ring open at the top right and an arrow leaving through it. Same shape as the icons in public/. */
function Mark() {
	return (
		<svg className="mark" viewBox="72 72 368 368" fill="none" aria-hidden="true">
			<path className="mark-ring" d="M386.7 158.4A163 163 0 1 1 352.3 124.6" />
			<path d="M185 327 379 133M307 134h64q8 0 8 8v64" strokeLinejoin="round" />
		</svg>
	);
}

/** `user` is undefined when nothing loaded it (an unknown address), so neither state is claimed. */
export function Header({ user }: { user?: User | null }) {
	const icon = { size: 20, "aria-hidden": true } as const;
	return (
		<header className="topbar">
			<div className="container topbar-inner">
				<Link to="/" className="wordmark" prefetch="intent">
					<Mark />
					{SITE_NAME}
				</Link>
				{/* On a phone this same list is the bar at the bottom of the screen. */}
				<nav className="mainnav" aria-label="Main">
					<NavLink to="/internships" prefetch="render">
						<Briefcase {...icon} />
						Internships
					</NavLink>
					<NavLink to="/companies" prefetch="render">
						<Building2 {...icon} />
						Companies
					</NavLink>
					{user ? (
						// Signed in, alerts are a section of the account page, so it is never "the current page".
						<Link to="/account#alerts">
							<Bell {...icon} />
							Alerts
						</Link>
					) : (
						<NavLink to="/alerts">
							<Bell {...icon} />
							Alerts
						</NavLink>
					)}
					{user ? (
						<NavLink to="/saved">
							<Bookmark {...icon} />
							Saved
						</NavLink>
					) : null}
				</nav>
				<div className="topbar-end">
					<ThemeToggle />
					{user ? (
						<UserMenu user={user} />
					) : user === null ? (
						<Link className="btn btn-sm btn-primary signed-out" to="/login">
							Sign in
						</Link>
					) : null}
				</div>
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
						<a href={ROASTIFY_URL} target="_blank" rel="noopener noreferrer">
							Roastify
						</a>
					</li>
					<li>
						<Link to="/#pass">Pass</Link>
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
