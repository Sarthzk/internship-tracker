import { getAuth } from "~/.server/auth";
import type { Route } from "./+types/api.auth";

/** Every /api/auth/* request (OAuth start/callback, session, sign-out, Telegram, delete user). */
const handle = ({ request, context }: Route.LoaderArgs | Route.ActionArgs) =>
	getAuth(context.cloudflare.env, new URL(request.url).origin).handler(request);

export const loader = handle;
export const action = handle;
