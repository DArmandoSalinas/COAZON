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

Use those same URLs in App Store Connect and keep `mobile/constants/legal.ts` resolving from `EXPO_PUBLIC_API_URL` (default). After editing HTML: `cp legal/*.html backend/legal/` and redeploy.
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
3. Categories: Health & Fitness (or Medical — answer ASC medical questions carefully; COAZON is a **wellness / logging** companion, **not** a regulated medical device).
4. Age rating / content: health info, no user-generated public content.
5. Required URLs in ASC:
   - Privacy Policy → `https://api-production-5ee0.up.railway.app/legal/privacy.html`
   - Support URL → `https://api-production-5ee0.up.railway.app/legal/support.html`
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
