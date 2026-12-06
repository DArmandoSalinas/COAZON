# COAZON — Production deploy checklist

## Backend (Railway)

**Live API:** https://api-production-5ee0.up.railway.app  
(`GET /health` and `GET /ready` should both return 200.)

Project is linked from `backend/` via the Railway CLI (`railway status`).

1. Create a Railway service from `backend/` (NIXPACKS; start command is in `railway.json`).
2. Attach the **PostgreSQL plugin** — reference it as `DATABASE_URL=${{Postgres.DATABASE_URL}}`.
3. Set environment variables:

   | Variable | Value |
   |---|---|
   | `COAZON_ENV` | `production` (boot fails fast on weak `SECRET_KEY` or missing/SQLite `DATABASE_URL`) |
   | `SECRET_KEY` | `python -c "import secrets; print(secrets.token_hex(32))"` |
   | `ACCESS_TOKEN_EXPIRE_MINUTES` | `30` (default). Short-lived access token; the app refreshes it |
   | `REFRESH_TOKEN_EXPIRE_DAYS` | `30` (default). Sliding; each refresh extends the session |
   | `SESSION_MAX_DAYS` | `180` (default). Hard cap from sign-in |
   | `ALLOWED_ORIGINS` | web origins only; native apps don't send `Origin`, so this can stay minimal |
   | `LOG_LEVEL` | `INFO` |
   | `OPENAI_API_KEY` | optional — leave unset to run without AI (app fully works manually) |
   | `TRUSTED_PROXY_COUNT` | `1` (Railway's proxy) |
   | `LAUNCH_COUNTRIES` | unset (default `MX,US`). Outer gate: any other country is closed regardless of the variables below |
   | `EU_REPRESENTATIVE` | unset. EU is out of scope for v1 |
   | `UK_REPRESENTATIVE` | unset. UK is out of scope for v1 |
   | `GIT_COMMIT_SHA` | short commit of the uploaded code (`railway up` has no git metadata); shown by `/health` |
   | `FAMILY_SHARING_ENABLED` | unset or `true` (default). Set `false` to switch family sharing off at once: every `/sharing/*` route except `/sharing/status` returns 404 `feature_disabled`, caregivers stop seeing data, and the app hides the menu row. No new build needed |

4. Verify: `GET /health` → 200 and `GET /ready` → 200 (`database: true`).
5. **Legal pages:** static HTML under `/legal/`. Version `2026-12-05` lives in
   `backend/legal_versions.py`. Bump procedure: edit `legal/*.html`, set
   `DOC_VERSION`, publish `backend/legal/` with `python backend/legal_render.py`, deploy.
   Operator details (legal name, RFC, governing city, and the pending address,
   privacy email, EU/UK representatives, privacy officer) live only in
   `legal/operator.json`; `legal/*.html` are templates. People who accepted an
   older version get HTTP 428 and the re-consent screen. Do not describe the
   pages as fully compliant.

   ```bash
   python backend/legal_render.py && python backend/legal_render.py --check
   curl -sI https://api-production-5ee0.up.railway.app/legal/privacy.html
   curl -s https://api-production-5ee0.up.railway.app/legal/versions.json
   ```

6. **Schema / Alembic:** the start command is `sh start.sh` (`railway.json`). It runs `release.py` (stamp an unversioned create_all database at `a762584f3328` after checking the baseline tables, snapshot the tables into a `premigrate_*` schema, then `alembic upgrade head`) and then uvicorn. With the `/health` health check, a failed migration leaves the previous deployment live. Production was migrated this way on 5 Dec 2026, and the steps below are for a manual run only.
   Boot still calls `create_all` for brand-new databases.
   Alembic revisions, in order: `a762584f3328` (original tables), `c4e8a1b2d3f0`
   (country, consents, user-set limits), `d5f1a7c3e9b2` (auth_sessions), `e7a2b4c6d8f1`
   (rate_limit_hits, login_guards), `f3b9d2c4a1e7` (users.tracked_metrics,
   users.weight_unit; idempotent, because boot may already have added the columns), then
   **head `a9c4e6f1b3d5`** (care_invites, care_shares, care_audit_log for family sharing; idempotent). Run the upgrade on
   production **before** this app build talks to the API.

   The existing Railway database was created by `create_all`, not by Alembic.
   Do **not** run `alembic stamp head` now. Head is `a9c4e6f1b3d5`, and stamping
   head would mark later migrations as applied without creating their tables.

   If this database has never been stamped:

   ```bash
   cd backend
   # against the production DATABASE_URL
   alembic stamp a762584f3328
   alembic upgrade head
   ```

   If it was already stamped at `a762584f3328` (the old head, before this release):

   ```bash
   alembic upgrade head
   ```

   For a later schema change: `alembic revision`, then `alembic upgrade head`
   on production. Do **not** rely on `create_all` to alter existing tables.

Notes:
- Rate limiting and the login backoff are stored in the application database
  (`rate_limit_hits`, `login_guards`), so several API instances share them. No Redis.
- **Sessions:** access tokens now name a row in `auth_sessions` and last 30
  minutes; refresh tokens rotate. Tokens issued by the previous backend (30-day,
  no session id) are refused after this deploy, so everyone signs in once more.
  Sign-out, password change (other devices), and account deletion revoke sessions.
- Tests: `cd backend && .venv/bin/python -m pytest`.

## Mobile (EAS)

1. `npm i -g eas-cli && eas login && eas init` (writes the project id into `app.json`).
2. In `eas.json`, replace `https://YOUR-BACKEND.up.railway.app` with the real Railway URL
   (both `preview` and `production` profiles). Production builds **throw at startup** if
   `EXPO_PUBLIC_API_URL` is missing — this is deliberate.
3. `eas build --platform ios` / `--platform android`, then `eas submit`.
4. Dev never needs `.env`: the app auto-derives the API host from Expo's dev server.

See also **`docs/APPLE_PUBLISH.md`** for TestFlight vs App Store readiness.

## Shipping a JS-only fix over the air (EAS Update)

Builds ≥ 6 embed `expo-updates` (runtime version `1.0.0`, channels `preview` /
`production` set per build profile in `eas.json`). For changes that touch **only
JS/TS/assets** (no new native modules, no app.json native config):

```bash
cd mobile
npx eas-cli update --channel production --message "fix: <what changed>"
```

Users get it on the next two app launches (download on first, applied on second).
Rules:
- **Never** OTA a change that adds/upgrades a native module or edits plugins/
  Info.plist — that needs a real EAS build + TestFlight/App Store.
- If `runtimeVersion` changes (e.g. app version bump), updates only reach builds
  with the same runtime version — cut a new build first, then update that channel.
- Verify an update with `npx eas-cli update:list --branch production`.

## Sentry (crash reporting) — activation checklist

Status 2026-12-06: org `coazon` (US). API: `SENTRY_DSN` set on Railway (done). App: DSN is in the `preview` and `production` profiles of `eas.json` (public identifier), active in 1.1 release builds only. Still open: accept the DPA, "Prevent Storing of IP Addresses", and (optional) `SENTRY_AUTH_TOKEN` as an EAS secret for source maps.


Both sides ship **disabled by default** and are safe no-ops until configured:

1. Create two Sentry projects (e.g. `coazon-mobile`, `coazon-api`).
2. Mobile: set `EXPO_PUBLIC_SENTRY_DSN` in `eas.json` env (both profiles) or as an
   EAS env var. The `@sentry/react-native/expo` plugin in `app.json` has no
   organization set; it reads `SENTRY_ORG` / `SENTRY_PROJECT` from EAS secrets.
3. Source maps: add `SENTRY_AUTH_TOKEN` as an EAS secret and remove
   `SENTRY_DISABLE_AUTO_UPLOAD` from `eas.json` (it is set to keep builds green
   while Sentry is unconfigured). Local Release builds also need
   `SENTRY_DISABLE_AUTO_UPLOAD=true` until that token exists, or Xcode fails
   at the upload step.
4. Backend: set `SENTRY_DSN` on the Railway service.
5. `send_default_pii` is off on both sides on purpose (health data) — keep it off.

## Invariants to preserve

- Alarms compare a reading with limits the person confirmed (`backend/alarms.py`). They stay silent until that confirmation. Never AI.
- Every AI endpoint returns 200 with `ai_available: false` when no key is set; manual flows always work.
- ES/EN dictionaries in `mobile/i18n/translations.ts` must stay key-for-key in sync (`en: typeof es` enforces this at compile time).

## Domain and legal URLs (2026-12-04)

- coazon.app is registered in Vercel (MasdasAI team), Vercel DNS. MX 10 mx1.improvmx.com, MX 20 mx2.improvmx.com, TXT `v=spf1 include:spf.improvmx.com ~all` added for privacy@coazon.app forwarding (ImprovMX account still to create).
- `PRIVACY_EMAIL` = privacy@coazon.app in `legal/operator.json`; rendered with `python backend/legal_render.py`.
- `EXPO_PUBLIC_LEGAL_BASE_URL=https://coazon.app/legal/` in `eas.json` (preview, production). https://coazon.app/legal/ must serve the pages (Vercel project rewriting `/legal/*` to the Railway API) before the next EAS build ships.
- Redeploy Railway so `backend/legal/*.html` carries the new email.
