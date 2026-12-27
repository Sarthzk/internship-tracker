import { z } from "zod";
import { aiReady } from "~/.server/ai";
import { setAlerts } from "~/.server/alerts";
import { getUser } from "~/.server/auth";
import { getDb } from "~/.server/db";
import { canEmail, setEmail } from "~/.server/digest";
import { saveResume } from "~/.server/kit";
import { askForPass, getPass, wantsPass } from "~/.server/pass";
import {
	getProfile,
	listBookmarks,
	profileSchema,
	removeApplication,
	saveProfile,
	toggleBookmark,
	trackListing,
	updateApplication,
} from "~/.server/personal";
import { hasPass, passFeatures } from "~/.server/plan";
import { addWatch, listWatches, removeWatch, sendTest } from "~/.server/watch";
import { canonicalCity } from "~/lib/cities";
import { safeNext } from "~/lib/safe-next";
import type { Route } from "./+types/api.me";

const intent = z.discriminatedUnion("intent", [
	z.object({ intent: z.literal("bookmark"), listingId: z.string().min(1).max(300) }),
	z.object({ intent: z.literal("track"), listingId: z.string().min(1).max(300) }),
	z.object({
		intent: z.literal("update"),
		id: z.string().max(100),
		status: z.string().optional(),
		notes: z.string().optional(),
	}),
	z.object({ intent: z.literal("remove"), id: z.string().max(100) }),
]);

/** What a shared page cannot show: who this is and what they saved. */
export async function loader({ request, context }: Route.LoaderArgs) {
	const env = context.cloudflare.env;
	const user = await getUser(request, env);
	if (!user)
		return { user: null, saved: [], profile: null, askedPass: false, pass: null, watch: null };
	const db = getDb(env.DB);
	const [marks, prof, askedPass, held, row, watches, features] = await Promise.all([
		listBookmarks(db, user.id),
		getProfile(db, user.id),
		wantsPass(db, user.id),
		hasPass(db, user),
		getPass(db, user.id),
		listWatches(db, user.id),
		passFeatures(env, db, user),
	]);
	return {
		user: { name: user.name, role: user.role },
		saved: marks.map((b) => b.listingId),
		// Only what "For you" ranks by; the browser does the ranking.
		profile: prof && {
			gradYear: prof.gradYear,
			degree: prof.degree,
			cities: prof.cities,
			categories: prof.categories,
		},
		askedPass,
		// endsAt is null for an admin with no pass of their own.
		pass: held
			? { endsAt: row && row.endsAt.getTime() > Date.now() ? row.endsAt.getTime() : null }
			: null,
		// null hides the Watch buttons.
		watch: features ? watches.map((w) => w.slug) : null,
	};
}

/** Asked again only after the student changes something, not on every page or filter. */
export const shouldRevalidate = ({ formMethod }: { formMethod?: string }) => Boolean(formMethod);

/** All personal writes. The user comes from the session, never from the form. */
export async function action({ request, context }: Route.ActionArgs) {
	const env = context.cloudflare.env;
	const user = await getUser(request, env);
	if (!user) return new Response("Sign in first", { status: 401 });
	const form = await request.formData();
	const db = getDb(env.DB);

	if (form.get("intent") === "alerts") {
		const ok = await setAlerts(db, user.id, form.get("on") === "1");
		return ok ? { ok: true } : new Response("Save your profile first", { status: 409 });
	}

	if (form.get("intent") === "email") {
		const on = form.get("on") === "1";
		const allowed = !on || (Boolean(env.RESEND_API_KEY) && canEmail(user));
		return { ok: allowed && (await setEmail(db, user.id, on)) };
	}

	if (form.get("intent") === "watch") {
		const slug = String(form.get("slug") ?? "").slice(0, 80);
		// Removing is always allowed: it is the student's own list.
		if (form.get("on") !== "1") {
			await removeWatch(db, user.id, slug);
			return { ok: true };
		}
		if (!(await passFeatures(env, db, user))) return new Response("Not found", { status: 404 });
		return { ok: await addWatch(db, user, slug) };
	}

	if (form.get("intent") === "test") {
		const token = env.TELEGRAM_LOGIN_BOT_TOKEN;
		if (!token || !(await passFeatures(env, db, user)))
			return new Response("Not found", { status: 404 });
		return { test: await sendTest(db, user.id, token) };
	}

	if (form.get("intent") === "pass") {
		await askForPass(db, user.id);
		return { ok: true };
	}

	if (form.get("intent") === "resume") {
		if (!aiReady(env)) return new Response("Not found", { status: 404 });
		return { ok: await saveResume(db, user.id, String(form.get("text") ?? "")) };
	}

	if (form.get("intent") === "profile") {
		const parsed = profileSchema.safeParse({
			gradYear: form.get("gradYear") || null,
			college: String(form.get("college") ?? "") || null,
			degree: String(form.get("degree") ?? "") || null,
			cities: form
				.getAll("cities")
				.flatMap((c) => String(c).split(","))
				.map((c) => canonicalCity(c) ?? c.trim())
				.filter(Boolean),
			categories: form.getAll("categories").map(String),
		});
		if (!parsed.success) return new Response("Invalid profile", { status: 400 });
		await saveProfile(db, user.id, parsed.data);
		return Response.redirect(
			new URL(safeNext(String(form.get("next") ?? ""), "/account"), request.url).href,
			303,
		);
	}

	const parsed = intent.safeParse(Object.fromEntries(form));
	if (!parsed.success) return new Response("Invalid request", { status: 400 });
	const d = parsed.data;
	try {
		if (d.intent === "bookmark") await toggleBookmark(db, user.id, d.listingId);
		else if (d.intent === "track") await trackListing(db, user.id, d.listingId);
		else if (d.intent === "update")
			await updateApplication(db, user.id, d.id, { status: d.status, notes: d.notes });
		else await removeApplication(db, user.id, d.id);
	} catch {
		return new Response("Invalid request", { status: 400 });
	}
	return { ok: true };
}
