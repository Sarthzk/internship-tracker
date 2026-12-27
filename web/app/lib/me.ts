import { useEffect } from "react";
import { useFetcher, useRouteLoaderData } from "react-router";
import type { loader as rootLoader } from "~/root";
import type { loader as meLoader } from "~/routes/api.me";

/** Who is signed in. Shared pages are rendered for nobody, so this comes from its own small request;
 *  personal pages already carry the user in the root data. */
export function useMe() {
	const root = useRouteLoaderData<typeof rootLoader>("root")?.user;
	const data = useFetcher<typeof meLoader>({ key: "me" }).data;
	return {
		user: data ? data.user : (root ?? null),
		saved: new Set(data?.saved),
		profile: data?.profile ?? null,
		askedPass: data?.askedPass ?? false,
		watch: data?.watch ?? null,
	};
}

/** Ask once per page load, and only when the browser says someone is signed in (see workers/member.ts).
 *  Every sign-in and sign-out here reloads the page. */
export function useLoadMe() {
	const { load, data } = useFetcher<typeof meLoader>({ key: "me" });
	useEffect(() => {
		if (/(?:^|; )zy_member=1/.test(document.cookie)) load("/api/me");
	}, [load]);
	useEffect(() => {
		if (data && !data.user) delete document.documentElement.dataset.member; // the session had ended
	}, [data]);
}
