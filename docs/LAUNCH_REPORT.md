# Launch report

Draft status. This note does not say the product meets every law.

## What changed

Marketing site in `web/`, Spanish by default, English with the ES/EN control. Notebook layout, heart mark, diary line, features, three steps, privacy, questions, privacy@coazon.app, and footer links to every legal page. App Store badge and `apple-itunes-app` use placeholder id `000000000`.

Legal pages stay a rewrite from `/legal/*` to the Railway API. That API serves `backend/legal/*.html`, which `backend/legal_render.py` writes from `legal/*.html` and `legal/operator.json`. The site does not keep a second copy.

Local Lighthouse on `http://127.0.0.1:8901/` (headless): performance 100, accessibility 100, best practices 100, SEO 100.

Welcome copy no longer says the app supports heart care. It says the diary, reminders, and a summary for the doctor.

`docs/ROADMAP.md` ranks later work. Items that need a new consent or a lawyer are listed and were not built.

## Launch pass, 4 Dec 2026 (America/Monterrey)

Local commits only; not pushed. Production (coazon.app) and Railway were not touched. The Maestro flows ran against a local backend (Postgres 16 in Docker, uvicorn on :8000, no OpenAI key, no Sentry DSN), because they include account deletion.

### Web preview (Vercel)

- Deployment `dpl_DeebKfi7ry67tKhAPzBdT1iFgMbh`, target **preview**, never promoted.
- URL: https://coazon-nv3g8wsu0-masdas-ai.vercel.app (Vercel Authentication on).
- Share link (expires 5 Dec 2026, 17:26 CST): https://coazon-nv3g8wsu0-masdas-ai.vercel.app/?_vercel_share=on9qRlwKmRMqMgbg4trnshKqlOfKBHKG
- Checked: `/` 200, `lang="es"` and the ES/EN switch; CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy` present. `/legal/privacy.html` 200 through the rewrite. `/legal/terms.html` 404 because Railway still runs the old build; that is fixed by item 4 below.

### Simulator QA (iPhone 17 Pro Max, iOS 26.5, Expo Go 54, Maestro 2.13)

**English, full pass:** US sign-up with every required consent box (Create stays disabled until all are ticked, including the consumer-health policy), notification permission, disclaimer, limits 140/90, 3-step onboarding, add medication, scan → "Enter manually" with AI off, blood pressure 128/82 (in range) and 165/95 (deterministic warning that quotes the user's own limits and 911), dose marked taken, all tabs, report, consent history with versions, change password (old password 401, new password 200), sign out/in, delete account (204, every related row count back to 0).

**Spanish, full pass:** Mexican sign-up as `qa-r4-es@example.com` (country México). Create stayed disabled until Terms, explicit health consent, and the 18+ box were ticked. The US consumer-health box was not shown. AI stayed off. Disclaimer ("Entiendo"), limits 140/90, onboarding (name Elena Navarro; Continuar stayed disabled until sex was chosen; Femenino). Change password: `Prueba-ES-Segura1!` then 401, `Nueva-ES-Clave#2` then 200. Delete account with the destructive confirmation ("Eliminar para siempre"); login after that was 401; users, consent_records, auth_sessions, limit_confirmations, metric_limits, metric_entries, medications, appointments, studies, emergency_contacts, and privacy_requests for that user id were all 0. After deletion the login screen was in Spanish (language reset to the device). The earlier ES walk-through with the seeded Mexican demo account (tabs, reading form, Mis límites, Privacidad and consent history, sign-out) still stands.

**Language after the follow-the-account fix:** signing in as the English demo account showed English; signing out returned the login screen to Spanish (device locale es-MX).

Known, not fixed (minor): English dates follow the device region (es-MX shows "4 Dec" instead of "Dec 4"); the Mexico privacy notice link is listed for every country, not only MX.

### Fixes (local commits)

| Commit | Fix |
|---|---|
| c5e9c10 | **Would break production:** on Postgres every rate-limited route (register, login, and the rest) returned 500. Bucket keys longer than 64 characters overflowed `VARCHAR(64)`; SQLite tests hid it. Keys are now capped, and pytest also runs on Postgres (`COAZON_TEST_DATABASE_URL`). |
| 5a77053 | The report blood-pressure diary used the UTC wall clock, so evening readings in Mexico counted for the next day. The client now sends `tz` / `tz_offset`. |
| 1b46813 | The report showed "100%" next to "Incomplete log"; the headline now uses the weakest track. |
| 180c0a2 | The "Evening" preset could save a time in the future (clamped to now); maxLength on the vitals fields; accessibility label on the text-fill button. |
| 2c75767 | Medication-form chips overflowed; past doses showed as "Next up" (now "Pending"); dose-count copy; removed "your heart thanks you" (implied claim); notes placeholder; birth-date wheel starts at 1970. |
| b4cabfc | The dose-time field accepted stray characters ("21:00? ") and the save failed with a 422; number pad, HH:MM formatting, padded before saving. |
| 2ae3350 | Lower form fields and Save sat hidden under the keyboard; insets and drag-to-dismiss. |
| 6d6bbc5 | Account deletion ran on one tap; now a destructive confirmation (ES/EN). |
| c8bc7b2 | "Mis límites" opened from Más had no way back; a back button shows once limits already exist (the first-run gate keeps none). |
| 7bc7779 | Language follows the account on sign-in and resets to the device on sign-out. Email and password fields get an error border when those details fail; the generic "Check the highlighted details" line no longer claims highlighting when nothing is marked. Onboarding no longer defaults sex to Male; Continuar stays disabled until a choice is made. |

### Screenshots

`marketing/screenshots/` (see its README): 7 screens each in ES and EN, from the iPhone 17 Pro Max simulator, demo data only, status bar overridden to 9:41 with a full battery and full signal.

- `{es,en}/raw/`: 1320×2868 (6.9"), unedited.
- `{es,en}/framed/`: 1320×2868, notebook-paper background, heart mark, one headline per screen from `marketing/app-store/listing-*.md`, no medical claims.
- `{es,en}/framed-6.5/`: 1284×2778, rendered from the same raw shots. No 6.5" simulator runtime is installed, so there are no raw 6.5" captures. App Store Connect accepts the 6.9" set alone for iPhone.
- ES: 01-hoy, 02-medicinas, 03-metricas, 04-reporte, 05-registro, 06-limites, 07-privacidad.
- EN: 01-today, 02-medications, 03-metrics, 04-report, 05-log, 06-limits, 07-privacy.
- `en/01-welcome.png` (1206×2622) is an older iPhone 17 Pro capture and is not a required store size.
- These shots were not added to the website in this pass, so Lighthouse was not re-run. The earlier local scores on `http://127.0.0.1:8901/` still stand: performance 100, accessibility 100, best practices 100, SEO 100.

### Tests

Run 4 Dec 2026, America/Monterrey, on this tree (including 7bc7779):

- `cd backend && .venv/bin/python -m pytest`: **104 passed** on SQLite, and **104 passed** on Postgres (`COAZON_TEST_DATABASE_URL=postgresql://qa:qa@127.0.0.1:55432/coazon_test`).
- `cd mobile && npx tsc --noEmit`: clean.
- `cd mobile && npx jest --ci`: **16 suites, 82 tests**, all passed.

Claims scan still includes `web/index.html`, `web/main.js`, and `marketing/`.

## Improvements pass, 5 Dec 2026 (America/Monterrey)

Small, low-risk fixes from the audit of the roadmap, the launch report's known issues, and a walk through the app. No new processor, secret, consent, or legal entity data. Alembic head unchanged (`e7a2b4c6d8f1`).

| Commit | Change |
|---|---|
| 51b92a9 | English dates on a Mexican phone now read month-first ("Saturday, December 5", not "5 December"). The phone region is used only when it is a region of the app language; times keep the phone's 12/24-hour setting. Date pickers use the same locale. |
| 3f432a8 | Privacy center lists the Mexican "Aviso de privacidad" only for Mexican accounts (or when the country is not known yet); the US consumer-health policy stays US-only. Data export shows progress and an error message instead of failing silently; a failed consent withdrawal is reported. |
| c47511c | Today shows a quiet note when doses marked offline are still waiting on the phone ("Tomas guardadas en este teléfono: 1. Se enviarán cuando haya conexión."). Pull-to-refresh sends the queue first. Roadmap item 5. |
| c60c40d | Dose-change dates show as readable local days (no slip to the day before from UTC parsing). |
| a0809ad | `GET /health` returns `commit` (short `RAILWAY_GIT_COMMIT_SHA`, or null), so a redeploy can be confirmed from outside. |
| 4c26c3d | Website: "Así se ve / See it" section with four real app screens per language (WebP 360/720 px, lazy, alt text from the store headlines, swaps with ES/EN). Local Lighthouse: 100/100/100/100. |
| 3a8075d | About text and tagline describe a diary instead of "the daily care of your heart"; the empty medications list names the next step. |
| 4b6c145 | `mobile/.maestro/`: repo smoke flows (sign-in, tabs, privacy links MX/US, English dates, empty meds, sign-out) and a README. |

Simulator checks (iPhone 17 Pro Max, phone region es-MX, local backend): Maestro `login`, `today_tabs`, `privacy_mx` (ES demo, MX), `privacy_us`, `dates_en` (EN demo, US), `meds_empty` (new empty MX account), `signout` all passed. Offline note checked by stopping the local API, marking a dose (note appeared, count 1), restarting the API and pulling to refresh (note cleared, dose synced).

Tests: pytest **106 passed** on SQLite and **106 passed** on Postgres 16; `tsc --noEmit` clean; jest **18 suites, 94 tests** passed.

Known, not fixed: the store screenshot `en/01-today` still shows "Friday, 4 December" from before the date fix; re-take it with the next screenshot pass.

## Phase B: glucose and weight, 5 Dec 2026 (America/Monterrey)

Glucose and weight are now first-class next to blood pressure. Alembic head is now **`f3b9d2c4a1e7`** (adds `users.tracked_metrics` and `users.weight_unit`; the migration is idempotent because boot may already have added the columns).

| Commit | Change |
|---|---|
| 5c79864 | API: glucose contexts (fasting, before a meal, after a meal, bedtime, other), plausible-range validation for every reading (BP 50–300 / 20–200 with diastolic below systolic, HR 20–300, glucose 20–600 mg/dL, weight 20–400 kg). Fixed glucose safety thresholds (below 54 or above 400 mg/dL) fire even before limits are confirmed; the message quotes the reading, the person's own limit and the emergency number (911 MX/US), and says to follow the plan the doctor gave. No insulin, dose, or food advice; no AI in alerts. Profile stores tracked metrics (existing users default to blood pressure only) and weight unit. Report adds glucose by time of day and a weight block (first, latest, change, BMI when height is known). |
| 2aad2fd | App: pick what to track (BP, glucose, weight) and kg/lb in onboarding and Mi perfil (US accounts default to lb). Log form: glucose time-of-day chips, weight entered in the person's unit, BMI preview, client-side ranges that match the API. Today: glucose glance card and "Registrar glucosa / peso" cards when tracked. Métricas opens on the first tracked metric and shows weight in the person's unit, BMI and change. Report screen and PDF: "Glucosa por momento" and "Peso". |
| a8760b1 | From simulator QA: glucose and weight open at "now" (the after-midnight "last night" default stays for blood pressure only); PDF builder moved to `services/reportHtml.ts` with tests; saving Mi perfil without touching the weight no longer drifts through lb rounding; glance card shows mg/dL beside the value; radio a11y state uses `selected`; Maestro flows `track_all`, `glucose_low`, `weight_lb`. |
| b26fd9a | Height or weight outside the API range now gets a specific message in onboarding and Mi perfil (it used to come back as a generic "check the data"). My limits shows glucose and weight only once they are tracked. |
| (docs) | Privacy policy data categories name the glucose time of day, the chosen metrics and the weight unit (DRAFT header kept, no version bump: same categories, clearer wording). Web and App Store drafts mention the fixed glucose safety threshold, kg/lb and the glucose-by-time report. `docs/LEGAL_REVIEW_CHECKLIST.md` item 17 asks counsel and a clinician to confirm the fixed thresholds and wording. |

Simulator checks (iPhone 17 Pro Max, es-MX region, local backend): Maestro `track_all` (ES and EN), `glucose_low` (48 mg/dL fasting → "Señal de alarma" with 911, no "insulina"), `weight_lb` (US demo: lb, BMI on Métricas and the report), `signout`. Onboarding step 2 shows the picker; an MX user saved `["blood_pressure","glucose"]`, kg.

Tests: pytest **141 passed** on SQLite and on Postgres 16; `tsc --noEmit` clean; jest **21 suites, 109 tests** passed.

## Phase C: family sharing, 5 Dec 2026 (America/Monterrey)

A person can let someone they trust read their diary. Nothing is shared by default. Alembic head is now **`a9c4e6f1b3d5`** (tables `care_invites`, `care_shares`, `care_audit_log`; idempotent). All legal documents are now version **2026-12-05**, so every existing account accepts the documents once more on next open.

How it stays safe:
- Off until the owner creates an invite. The owner picks what the other person sees: doses, readings, alerts (any mix). Ticking the share-consent box is required; it is stored as `share_consent` with the version.
- The code (for example `FQ8W-3DEJ`, or the link `coazon://share?code=…`) works once and expires in 48 h. Only its SHA-256 hash is stored. Accepting is rate limited.
- Accepting is not enough: the owner sees the person's name and masked email and has to approve. Before that the caregiver gets 404 on the summary.
- Read-only. The caregiver view is a 7-day summary (dose counts, latest readings, records outside the owner's limits). There is no write route for caregivers, and medication names stay blank if the owner hides them.
- Widening what someone sees asks again ("¿Compartir más datos?") and records consent again. Narrowing does not.
- The owner can remove access, the caregiver can stop following, and both take effect on the next request. Every step lands in an activity log the owner can read (views at most once an hour). Both accounts' deletion removes the rows; the data export includes them.
- Notices (unlogged doses, alerts, last 48 h) are in-app only, opt-in by the caregiver, and only for scopes the owner granted. No push.
- Server switch: `FAMILY_SHARING_ENABLED=false` on Railway turns every `/sharing/*` route except `/sharing/status` into 404 `feature_disabled`, and the app hides the menu row. No new build.

| Commit | Change |
|---|---|
| ddcc3fa | API: models, migration `a9c4e6f1b3d5`, `routes/sharing.py` (invites, accept, approve/decline, scopes, revoke, leave, summary, notices, audit, status), export, legal version 2026-12-05, new `legal/share-consent.html` (DRAFT), sharing paragraph in the privacy policy (ES and EN). 21 tests in `tests/test_sharing.py`. |
| 3ec73fe | App: Más › Compartir con familia (shown only when `/sharing/status` is enabled), invite with scopes and consent, code with "Enviar código" (share sheet), approve/decline, edit access, remove access, activity; "Tengo un código"; read-only caregiver screen with notice switches; `coazon://share?code=` deep link. ES/EN keys. |
| 0aa8350 | From simulator QA: the new code shows in place of the form, the follow section comes first for caregivers and deep links, singular notice wording, caregiver weight in their unit, `testID` on buttons, Maestro `share_invite`, `share_accept`, `share_caregiver_view`. |
| (docs) | PRODUCTION_NOTES (head, `FAMILY_SHARING_ENABLED`), ROADMAP row 7, DPIA risk row, records of processing row, LEGAL_REVIEW_CHECKLIST items 19 (share consent) and 20 (re-consent from the version bump). |

Simulator checks (iPhone 17 Pro Max, local backend, two accounts): the re-consent screen after the version bump; owner (ES) creates an invite, the code is shown; caregiver accepts, a second use of the same code gets `invite_invalid`; owner approves; widening to alerts asks for confirmation; activity log lists every step; caregiver (EN) sees the read-only view with a 52 mg/dL alert and weight in lb, turns on alert notices, sees "Laura: 1 record outside their limits in 48 h" and a badge on Más; owner removes access and the caregiver's summary returns 404 at once; with `FAMILY_SHARING_ENABLED=false` the row disappears from Más; the deep link opens the screen with the code filled in. Maestro `share_invite`, `share_accept`, `share_caregiver_view`, `signout`, `login` passed.

Tests: pytest **158 passed** on SQLite and on Postgres 16; `tsc --noEmit` clean; jest **23 suites, 115 tests** passed.

## Production deploy, 5 Dec 2026 (America/Monterrey)

The API on Railway now runs this code. `/health` returns `{"status":"ok","service":"coazon-api","commit":"3210768"}`. Before this it ran a build from 31 Aug 2026.

How the database was moved:
- **Backup.** No off-site dump was possible. Postgres has only an internal URL, no TCP proxy. The only CLI way in is `railway ssh`, which needs a new SSH key on the account. Instead, the release step copied every table into the schema `premigrate_a762584f3328_20261205083104` in the same database, then migrated. Production held **5 users and 178 rows** in 11 tables. That is pre-launch test data.
- **Release step.** `backend/start.sh` runs `release.py`, then uvicorn (`railway.json`, with a `/health` health check):
  - It takes an advisory lock.
  - If the database has app tables but no `alembic_version`, it checks that every baseline table exists, then stamps `a762584f3328`.
  - It snapshots the tables, then runs `alembic upgrade head`.
  - The migrations after the baseline skip anything that already exists (`migration_helpers.py`).
  - I tested it against an empty Postgres, a database built by the 31 Aug code (`fcd2783`) with a user in it, and a database where the new boot ran before the migration. All three end with the same schema, and `alembic check` is clean.
- **Result in production:** `stamped … a762584f3328`, then `upgraded a762584f3328 -> a9c4e6f1b3d5`. The next boot logged `already at head`.

| Deployment | Result |
|---|---|
| c9894e75 | **Failed at build start, before touching the database.** Railway installed SQLAlchemy 2.1, which makes `postgresql://` use psycopg 3, and we ship psycopg2. The health check kept the 31 Aug deployment live, so there was no downtime. Fixed in 610ae1f: requirements are pinned to the versions the tests use, and the driver is named in the URL. |
| e5dbedb9 (610ae1f) | Success. Migration ran. |
| ba3e56dc (3210768) | Success. `/legal/terms`, `/legal/privacy` and the other pages now answer without `.html`. |

Service variables added: `FAMILY_SHARING_ENABLED=true` and `GIT_COMMIT_SHA` (feeds `/health`). No secret changed.

Checks after the deploy:
- `https://coazon.app/legal/terms`, `/legal/privacy`, `/legal/terms.html` and `/legal/share-consent` return 200 with the DRAFT header.
- `/legal/versions.json` returns 200 with version 2026-12-05.
- `/ready` returns 200.
- Smoke test with a throwaway MX account: register 201, confirm limits 200.
  - Blood pressure 128/82, glucose 104 fasting and weight 72.4 kg were each 201.
  - Glucose 48 was 201 with an alarm quoting 911. Glucose 5 was 422.
  - Report 200. `/sharing/status` enabled. An invite without consent returned 428.
  - Account delete returned 204, and logging in afterwards returned 401.

Tests: pytest **163 passed** on SQLite and on Postgres 16, both with Python 3.12 and the pinned requirements (same as Railway).

To do: drop the snapshot schema once you are happy with the release. It holds a copy of the pre-launch rows, including any account deleted after today: `DROP SCHEMA premigrate_a762584f3328_20261205083104 CASCADE;`

## App Store readiness, 5 Dec 2026 (America/Monterrey)

**Launch scope: Mexico and the United States only.** Diego dropped the EU and UK for v1. Enforced on the server (`LAUNCH_COUNTRIES`, default `MX,US`; every other country gets 403 `region_unavailable`), in the app (sign-up offers MX/US from build 8), and in the store availability. Verified on production after deploy `af0d63f`: `/regions/MX` and `/regions/US` enabled; DE, GB, ES, CA closed; registering with DE returns 403.

Legal (DRAFT headers kept): the privacy policy states the territorial scope; EU/UK representative, Brazil and Quebec sections removed; terms and support aligned; privacy officer is Diego Armando Salinas Lugo (privacy@coazon.app). Document version unchanged (2026-12-05), so no extra re-consent. Live at https://coazon.app/legal/privacy.

- Builds: build 7 (`ae2faeb6`, commit 674b9a7) finished. Build 8 (`50857edd`, commit af0d63f, MX/US-only sign-up) queued.
- App Store Connect access: the App Store Connect API key stored on EAS (key id 67R7HB4BWA) works for `eas submit` and `eas metadata:push`, with no Apple ID password.
- Listing: `mobile/store.config.js` (es-MX, en-US): name, subtitle, promo text, description (glucose, weight, family sharing, no medical claims), keywords, URLs, Health & Fitness, 18+ rating, copyright, review contact, review notes, 6.9" screenshots. The demo credentials come from `~/coazon_qa/app_review_demo.txt` at push time.
- App Review demo account: `appreview@coazon.app` in production (US, 3 medications, 13 days of doses, blood pressure, glucose, weight, a contact and an appointment). The password is not in git.
- **Blocked:** `eas submit` and `eas metadata:push` both return Apple 403 "A required agreement is missing or has expired". The Account Holder (Diego) must accept it at https://appstoreconnect.apple.com/business (and https://developer.apple.com/account if prompted). Then: `eas submit -p ios --profile production --latest` and `eas metadata:push`.
- In the App Store Connect web UI only (not in the API key flow): App Privacy labels (STORE_COMPLIANCE.md), Price = Free, Availability = Mexico + United States.
- Retried 5 Dec evening: build 8 (`50857edd`) submission `120ddde0` and `eas metadata:push` still fail with the same Apple agreement 403.
- App Privacy answers to type into the web UI: `docs/APP_PRIVACY_LABELS.md`.
- Address: when it arrives run `python3 scripts/set_address.py "<address>" --deploy` (renders, tests, commits, pushes, redeploys Railway, checks the live page).
- Submit for Review waits on `[[ADDRESS]]`.

## Still yours

1. Sign the processor DPAs. Confirm OpenAI training is off and Railway encryption at rest is on, and write down the date.
2. Not applicable for v1: EU/UK are out of scope (MX and US only). Representatives are only needed if those regions open later.
3. Professional review of the legal HTML, starting with the SABG July 2026 checkbox point in `docs/LEGAL_REVIEW_CHECKLIST.md`, and the new share consent (items 19 and 20).
4. Done 5 Dec: Railway redeployed, production at Alembic head `a9c4e6f1b3d5` (see Production deploy above). Left for you: drop the `premigrate_…` snapshot schema when satisfied.
5. A new EAS build after the API is redeployed. Permission strings and the iOS privacy manifest are native.
6. App Store submission: accept the Apple agreement, give `[[ADDRESS]]`, and set App Privacy, price and availability in App Store Connect (see App Store readiness above). Demo account and privacy officer are filled. The real app id (6793733329) still has to replace `000000000` on the site.

These six are not done.
