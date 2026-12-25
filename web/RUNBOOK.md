# Runbook

## First deploy (owner)
1. `npx wrangler login`, then create the alert queues (see Personal alerts). Nothing else by hand: the first deploy creates the D1 database.
2. Workers Builds: root `web`, build `npm run build`, deploy `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`.
3. Secrets (`npx wrangler secret put NAME`): `INGEST_SECRET`, `BETTER_AUTH_SECRET`, and when ready `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET`, `TELEGRAM_LOGIN_BOT_TOKEN`.
4. GitHub repo secrets: `SITE_INGEST_URL` (`https://<worker>/api/ingest`) and `INGEST_SECRET` (same value).

## Make yourself admin
Sign in once, then:
`npx wrangler d1 execute DB --remote --command "update user set role='admin' where email='<your email>'"`
(Telegram-only users have a placeholder email; use `where id='...'`.) `/admin` shows 404 to everyone else.

## Staying on the free plan
A Worker gets 10 ms of CPU per request, a Durable Object 30 seconds. So `workers/app.ts` only checks limits and serves saved pages, and `Renderer` (a Durable Object) runs the app itself. Keep heavy code out of `workers/app.ts`.
Daily free limits, reset at 05:30 IST: 100,000 Worker requests, 100,000 Durable Object requests, 5 million D1 rows read.
Cloudflare security rules (dashboard, not in this repo) stop requests before they count: scanner addresses; meta-webindexer and OVH (AS16276) on home page filter addresses; any visitor over 200 requests in 10 s.

## Roll back a bad deploy
Cloudflare cannot roll back past the version that added `Renderer` (migration `v2`). To undo that one, revert the code but keep the class and its migration, and deploy again.

`npx wrangler rollback` (or the Deployments tab on the Worker). The database is not rolled back: migrations only add.

## Restore data
D1 Time Travel keeps 30 days: `npx wrangler d1 time-travel restore DB --timestamp=<ISO time>`.
Listings are rebuilt on the next tracker run anyway; user data (profiles, saved, applications) is only in D1.

## Rotate a secret
`npx wrangler secret put INGEST_SECRET` and update the GitHub secret with the same value. Rotating `BETTER_AUTH_SECRET` signs everyone out.

## Personal alerts (Cloudflare Queues)
Create both queues once, **before** deploying a version that uses them:
`npx wrangler queues create internship-alerts` and `npx wrangler queues create internship-alerts-dlq`
(staging: the same names ending in `-staging`).

- Ingest queues the new listing ids; the consumer (`app/.server/alerts.ts`) matches 100 subscribers per message and sends at most 15 alerts per message, one message at a time.
- Telegram 429 waits as long as Telegram asks. Server and network errors wait 30 s, doubling up to 1 h. After 8 retries (about 2 h) the message goes to `internship-alerts-dlq`.
- Watch: Worker logs with `event` = `alerts_retry`, `alerts_enqueue_failed` or `alert_rejected`, and the DLQ's backlog in the dashboard. Workers Free deletes queued and dead messages after 24 h.
- After fixing the cause, a dead message can be sent to `internship-alerts` again as it is (JSON). Alerts already delivered are skipped.
- Workers Free allows 10,000 queue operations a day, about 3 per message. D1's 100,000 written rows a day run out first: an alert writes 3, so plan for well under 30,000 alerts a day.

## Kill switches
- Stop personal alerts: `npx wrangler queues pause-delivery internship-alerts` (`resume-delivery` to go on; on Workers Free, messages older than 24 h are gone).
- Stop live updates: remove the `/api/live` branch in `workers/app.ts` (pages fall back to refetch on focus).
- Stop ingest writes: delete the Worker secret `INGEST_SECRET` (every ingest then answers 401).
- Hide a bad listing: `/admin`.

## Daily email

Sent by Resend at 02:30 UTC (08:00 IST) from `daily@zeroyoe.app`; code in `app/.server/digest.ts`.
Off, and hidden on the account page, until the `RESEND_API_KEY` secret is set. To switch it on:

1. Create a Resend account and add the domain `zeroyoe.app`.
2. Add the DNS records Resend shows to the Cloudflare zone, then press Verify in Resend.
3. Create an API key with sending access only and run `npx wrangler secret put RESEND_API_KEY`.

Free plan: 100 emails a day, so there are 100 places (`EMAIL_PLACES`). Failures log `digest_failed`.
To switch it off, delete the secret.

## Application kit

For one role, resume fit and words to apply with; code in `app/.server/kit.ts`, limits in `plan.ts`.
Off, and hidden everywhere, until `npx wrangler secret put GROQ_API_KEY` is run. To switch it off,
delete the secret. Model: `KIT_MODEL`. Keep it a Groq production model: preview models are outside its data agreement.
It shares the model's limit with anything else on the same Groq account.
Free plan: about one kit a minute (8,000 tokens a minute) and 80 a day (`KITS_PER_DAY`).
Failures log `kit_failed` with the status only.
