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

4. Verify: `GET /health` → 200 and `GET /ready` → 200 (`database: true`).
5. Schema is created via `create_all` at boot. If you later change columns on an
   existing production DB, introduce Alembic before deploying that change —
   `create_all` never alters existing tables.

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

## Invariants to preserve

- Alarms are deterministic threshold rules (`backend/seed.py`, `routes/metrics.py`). Never AI.
- Every AI endpoint returns 200 with `ai_available: false` when no key is set; manual flows always work.
- ES/EN dictionaries in `mobile/i18n/translations.ts` must stay key-for-key in sync (`en: typeof es` enforces this at compile time).
