# COAZON — Apple / TestFlight publish checklist

Use this to go from “code ready” to a TestFlight build, then App Store review.

## Verdict guide

| Stage | Ready when… |
|---|---|
| **EAS iOS build** | `eas init` done (`extra.eas.projectId` in `app.json`), Apple Developer account, `eas build --platform ios --profile preview` |
| **TestFlight** | Build succeeds, ASC app record exists (`com.coazon.app`), submitted via `eas submit` or Transporter |
| **App Store submit** | Privacy Policy + Support URLs are **public HTTPS pages** on the API host (`/legal/*.html`), ASC medical questionnaire answered, screenshots + description ready |

**Current product code** is in good shape for an **internal / TestFlight** build once EAS project id + Apple credentials are set. Legal pages ship with the FastAPI backend at:

- `https://api-production-5ee0.up.railway.app/legal/privacy.html`
- `https://api-production-5ee0.up.railway.app/legal/support.html`

Use those URLs in App Store Connect until a custom domain is live (`EXPO_PUBLIC_LEGAL_BASE_URL`, for example `https://coazon.app/legal/`). Also link the consumer health data policy in the description. After editing HTML, bump `backend/legal_versions.py`, copy `legal/*.html` to `backend/legal/`, and redeploy. People who accepted an older version get the re-consent screen. This release changes permission strings, so ship a new EAS build, not an OTA update. Run `alembic upgrade head` (`c4e8a1b2d3f0`) before the new build talks to production.
---

## 1. One-time Expo / EAS

```bash
cd mobile
npm i -g eas-cli
eas login
eas init          # writes projectId into app.json
eas build:configure
```

Confirm `eas.json` production/preview both use:

`EXPO_PUBLIC_API_URL=https://api-production-5ee0.up.railway.app`

## 2. Apple Developer / App Store Connect

1. Create App ID / app: bundle `com.coazon.app`, name **COAZON**.
2. Encryption: app declares `usesNonExemptEncryption: false` (already in `app.json`).
3. Category: **Health & Fitness**, not Medical. COAZON logs, reminds, and shows limits the person set. It does not diagnose. See `docs/REGULATORY_POSITION.md`.
4. Age rating / content: health info, no user-generated public content.
5. Required URLs in ASC:
   - Privacy Policy → `https://coazon.app/legal/privacy`
   - Support URL → `https://coazon.app/legal/support`
   - Marketing URL → `https://coazon.app`
7. Listing, age rating, review notes and screenshots live in `mobile/store.config.js` (EAS Metadata). Push with `cd mobile && eas metadata:push --profile production` (uses the App Store Connect API key stored on EAS; no Apple ID password). The demo credentials are read from `~/coazon_qa/app_review_demo.txt`, never from git.
8. Not covered by EAS Metadata (set in the App Store Connect web UI): App Privacy labels (answers in `docs/STORE_COMPLIANCE.md`), Pricing (Free) and Availability (**Mexico and United States only**).
6. In-app links resolve from the API base via `mobile/constants/legal.ts` (optional env overrides: `EXPO_PUBLIC_PRIVACY_URL` / `EXPO_PUBLIC_SUPPORT_URL`).

## 3. Build & TestFlight

```bash
cd mobile
eas build --platform ios --profile preview     # internal / TestFlight-bound
# or
eas build --platform ios --profile production
eas submit --platform ios --latest
```

Smoke-test on device:

- [ ] Sign up / sign in / sign out / delete account
- [ ] Onboarding completes; profile loads after relaunch
- [ ] Meds CRUD + local notifications (grant permission)
- [ ] Scan prescription (camera + photo library) → editable review → save
- [ ] Metrics + threshold alarms (deterministic; no AI)
- [ ] Report PDF share
- [ ] Emergency contacts / dial
- [ ] Language ES ↔ EN
- [ ] Airplane mode → connection error + retry

## 4. Backend (already live)

- API: https://api-production-5ee0.up.railway.app  
- Check `/health`, `/ready`, `/ai/status` before each store build.
- Keep `COAZON_ENV=production`, strong `SECRET_KEY`, Postgres `DATABASE_URL`.

## 5. Store copy reminders

- State clearly: **not a medical device**; does not diagnose or prescribe.
- Screenshots: Today, Meds, Metrics, Report, Emergency — large type, Spanish primary if Mexico/LATAM first.


## EAS Metadata notes (5 Dec 2026)

`mobile/store.config.js` is the source of truth for version 1.0.0 (es-MX and en-US). It includes `socialMedia: false` and `socialMediaAgeRestricted: false` (required by the App Store Connect API since Sep 2026; COAZON has no social feed). eas-cli 28.2.0's schema and `@expo/apple-utils` do not send those fields yet; a one-time patched 28.2.0 was used for the successful `metadata:push`. Re-push after a CLI update, or patch `getAgeRating` / `AgeRatingDeclaration.updateAsync` the same way.

Not set by EAS Metadata (web UI still required): App Privacy (`docs/APP_PRIVACY_LABELS.md`), Price (Free), Availability (Mexico and United States only), selecting build 8 on version 1.0.0, and Submit for Review (waits on `[[ADDRESS]]`).
