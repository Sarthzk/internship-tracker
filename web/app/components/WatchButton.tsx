import { Link, useFetcher, useRouteLoaderData } from "react-router";
import { useMe } from "~/lib/me";

/** Shared pages are rendered for nobody, so whether to show this comes with /api/me. */
export function WatchButton({ slug, company }: { slug: string; company: string }) {
	const me = useMe();
	const open = useRouteLoaderData<{ passOpen?: boolean }>("root")?.passOpen;
	const f = useFetcher<{ ok: boolean }>();
	if (me.watch) {
		const on = f.formData ? f.formData.get("on") === "1" : me.watch.includes(slug);
		return (
			<f.Form method="post" action="/api/me" className="watch">
				<input type="hidden" name="intent" value="watch" />
				<input type="hidden" name="slug" value={slug} />
				<input type="hidden" name="on" value={on ? "0" : "1"} />
				<button type="submit" className="btn btn-sm" aria-pressed={on}>
					{on ? "Watching" : "Watch"}
					<span className="visually-hidden"> {company}</span>
				</button>
				{f.data?.ok === false ? (
					<span className="notice" role="alert">
						You can watch 20 companies. Remove one on your account page.
					</span>
				) : null}
			</f.Form>
		);
	}
	if (!open) return null;
	return (
		<details className="watch">
			<summary className="btn btn-sm">
				Watch<span className="visually-hidden"> {company}</span>
			</summary>
			<p className="notice">
				With the pass, you get a Telegram message for every new role at {company}.{" "}
				<Link to="/#pass">See the pass</Link>
			</p>
		</details>
	);
}
