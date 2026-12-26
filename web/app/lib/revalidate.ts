import type { ShouldRevalidateFunctionArgs } from "react-router";

/** Skip the server when only the part after "?" changes: filters are worked out from data the browser
 *  already has. Saving something (a POST) and an explicit refresh still ask again. */
export function unlessOnlySearchChanged({
	currentUrl,
	nextUrl,
	formMethod,
	defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs): boolean {
	const saving = formMethod && formMethod !== "GET"; // the search box is a GET form
	const sameList = currentUrl.pathname === nextUrl.pathname && currentUrl.search !== nextUrl.search;
	return sameList && !saving ? false : defaultShouldRevalidate;
}
