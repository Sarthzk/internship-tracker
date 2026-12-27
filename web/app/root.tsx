import {
	isRouteErrorResponse,
	Links,
	Meta,
	Outlet,
	Scripts,
	ScrollRestoration,
	useNavigation,
	useRouteLoaderData,
} from "react-router";
import { aiReady } from "./.server/ai";
import { getUser } from "./.server/auth";
import { passMode } from "./.server/plan";
import type { Route } from "./+types/root";
import { Footer, Header } from "./components/Header";
import "./app.css";
import { useLoadMe, useMe } from "./lib/me";
import { useSafariPrefetch } from "./lib/preload";
import { unlessOnlySearchChanged } from "./lib/revalidate";
import { SITE_NAME, SITE_URL } from "./lib/site";

export const shouldRevalidate = unlessOnlySearchChanged;

// Runs before first paint so there is no flash of the wrong theme.
const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}if(/(?:^|; )zy_member=1/.test(document.cookie))document.documentElement.dataset.member="";`;

export async function loader({ request, context }: Route.LoaderArgs) {
	const env = context.cloudflare.env;
	return { user: await getUser(request, env), kit: aiReady(env), passOpen: passMode(env) === "on" };
}

export function Layout({ children }: { children: React.ReactNode }) {
	const root = useRouteLoaderData<typeof loader>("root");
	const { user } = useMe();
	useLoadMe();
	const busy = useNavigation().state !== "idle";
	useSafariPrefetch();
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<meta name="color-scheme" content="light dark" />
				<script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
				<link rel="icon" href="/favicon.ico" sizes="32x32" />
				<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
				<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
				<link rel="manifest" href="/site.webmanifest" />
				<meta property="og:site_name" content={SITE_NAME} />
				<meta property="og:type" content="website" />
				<meta property="og:image" content={`${SITE_URL}/og.png`} />
				<meta property="og:image:width" content="1200" />
				<meta property="og:image:height" content="630" />
				<meta name="twitter:card" content="summary_large_image" />
				<Meta />
				<Links />
			</head>
			<body>
				{busy ? <div className="loading-bar" aria-hidden="true" /> : null}
				<Header user={root ? user : undefined} />
				{children}
				<Footer />
				<ScrollRestoration />
				<Scripts />
			</body>
		</html>
	);
}

export default function App() {
	return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	let message = "Oops!";
	let details = "An unexpected error occurred.";
	let stack: string | undefined;

	if (isRouteErrorResponse(error)) {
		message = error.status === 404 ? "404" : "Error";
		details =
			error.status === 404 ? "The requested page could not be found." : error.statusText || details;
	} else if (import.meta.env.DEV && error && error instanceof Error) {
		details = error.message;
		stack = error.stack;
	}

	return (
		<main className="container error-box">
			<h1>{message}</h1>
			<p>{details}</p>
			<p>
				<a className="btn" href="/internships">
					Back to all internships
				</a>
			</p>
			{stack && (
				<pre style={{ overflowX: "auto" }}>
					<code>{stack}</code>
				</pre>
			)}
		</main>
	);
}
