/** A cookie the page script can read that only says "someone is signed in here". Shared pages look the same
 *  to everyone, so this is how the browser knows to ask /api/me for its own name and saved roles. It grants
 *  nothing: every personal read and write still checks the session. */
const HINT = "zy_member=";

export function syncMemberHint(request: Request, response: Response): void {
	const cookie = request.headers.get("cookie") ?? "";
	const session = cookie.includes("better-auth.session_token=");
	if (session === cookie.includes(`${HINT}1`)) return;
	const age = session ? 60 * 60 * 24 * 30 : 0;
	response.headers.append(
		"Set-Cookie",
		`${HINT}${session ? "1" : ""}; Path=/; Max-Age=${age}; SameSite=Lax; Secure`,
	);
}
