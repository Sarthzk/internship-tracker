/** Secrets are set with `wrangler secret put` and are not in wrangler.jsonc, so type them here. */
interface Env {
	INGEST_SECRET: string;
	RESEND_API_KEY?: string; // unset: the daily email is off
	BETTER_AUTH_SECRET: string;
	// AI providers (app/.server/ai.ts). With none in use the application kit is off.
	GROQ_API_KEY?: string;
	CEREBRAS_API_KEY?: string;
	/** Which to use, first first, e.g. "groq,cerebras". Unset: "groq". */
	AI_ORDER?: string;
	/** Requests a day for each, e.g. "groq=80,cerebras=40". Unset: the defaults in ai.ts. */
	AI_CAPS?: string;
	GOOGLE_CLIENT_ID?: string;
	GOOGLE_CLIENT_SECRET?: string;
	GITHUB_CLIENT_ID?: string;
	GITHUB_CLIENT_SECRET?: string;
	/** Token of the login bot (not the owner-alerts bot) and its public @username. */
	TELEGRAM_LOGIN_BOT_TOKEN?: string;
	TELEGRAM_LOGIN_BOT_USERNAME?: string;
	/** Secret half of the waitlist form's Turnstile widget. */
	TURNSTILE_SECRET?: string;
	/** Launch switch for the paid pass: "off" (also when unset), "admin" or "on". */
	PASS_MODE?: string;
}
