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
   | `ACCESS_TOKEN_EXPIRE_DAYS` | `30` (default) |
   | `ALLOWED_ORIGINS` | web origins only; native apps don't send `Origin`, so this can stay minimal |
   | `LOG_LEVEL` | `INFO` |
   | `OPENAI_API_KEY` | optional — leave unset to run without AI (app fully works manually) |
   | `TRUSTED_PROXY_COUNT` | `1` (Railway's proxy) |
   | `EU_REPRESENTATIVE` | unset until counsel appoints one; EU registration stays closed |
   | `UK_REPRESENTATIVE` | unset until counsel appoints one; UK registration stays closed |

4. Verify: `GET /health` → 200 and `GET /ready` → 200 (`database: true`).
5. **Legal pages:** static HTML under `/legal/`. Version `2026-12-04` lives in
   `backend/legal_versions.py`. Bump procedure: edit `legal/*.html`, set
   `DOC_VERSION`, copy into `backend/legal/`, deploy. People who accepted an
   older version get HTTP 428 and the re-consent screen. Do not describe the
   pages as fully compliant.

   ```bash
   cp legal/*.html backend/legal/
   curl -sI https://api-production-5ee0.up.railway.app/legal/privacy.html
   curl -s https://api-production-5ee0.up.railway.app/legal/versions.json
   ```

6. **Schema / Alembic:** boot still calls `create_all` for brand-new databases.
   Alembic revisions: `a762584f3328` (original tables), then `c4e8a1b2d3f0`
   (country, consents, user-set limits). Run the upgrade on production
   **before** this app build talks to the API.

   The existing Railway database was created by `create_all`, not by Alembic.
   Do **not** run `alembic stamp head` now. Head is `c4e8a1b2d3f0`, and stamping
   head would mark the consent migration as applied without creating the tables.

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
- Rate limiting is in-memory (single instance). If you scale horizontally, move it to Redis.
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

Both sides ship **disabled by default** and are safe no-ops until configured:

1. Create two Sentry projects (e.g. `coazon-mobile`, `coazon-api`).
2. Mobile: set `EXPO_PUBLIC_SENTRY_DSN` in `eas.json` env (both profiles) or as an
   EAS env var; replace `YOUR_SENTRY_ORG` in `app.json` → `@sentry/react-native/expo`
   plugin options.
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
