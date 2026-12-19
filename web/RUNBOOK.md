# Runbook

## First deploy (owner)
1. `npx wrangler login`, then in Cloudflare create nothing by hand: the first deploy creates the D1 database.
2. Workers Builds: root `web`, build `npm run build`, deploy `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy`.
3. Secrets (`npx wrangler secret put NAME`): `INGEST_SECRET`, `BETTER_AUTH_SECRET`, and when ready `GOOGLE_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET`, `TELEGRAM_LOGIN_BOT_TOKEN`, `TELEGRAM_LOGIN_BOT_USERNAME`.
4. GitHub repo secrets: `SITE_INGEST_URL` (`https://<worker>/api/ingest`) and `INGEST_SECRET` (same value).

## Make yourself admin
Sign in once, then:
`npx wrangler d1 execute DB --remote --command "update user set role='admin' where email='<your email>'"`
(Telegram-only users have a placeholder email; use `where id='...'`.) `/admin` shows 404 to everyone else.

## Roll back a bad deploy
`npx wrangler rollback` (or the Deployments tab on the Worker). The database is not rolled back: migrations only add.

## Restore data
D1 Time Travel keeps 30 days: `npx wrangler d1 time-travel restore DB --timestamp=<ISO time>`.
Listings are rebuilt on the next tracker run anyway; user data (profiles, saved, applications) is only in D1.

## Rotate a secret
`npx wrangler secret put INGEST_SECRET` and update the GitHub secret with the same value. Rotating `BETTER_AUTH_SECRET` signs everyone out.

## Kill switches
- Stop live updates: remove the `/api/live` branch in `workers/app.ts` (pages fall back to refetch on focus).
- Stop ingest writes: delete the Worker secret `INGEST_SECRET` (every ingest then answers 401).
- Hide a bad listing: `/admin`.
