# COAZON — Apple / TestFlight publish checklist

Use this to go from “code ready” to a TestFlight build, then App Store review.

## Verdict guide

| Stage | Ready when… |
|---|---|
| **EAS iOS build** | `eas init` done (`extra.eas.projectId` in `app.json`), Apple Developer account, `eas build --platform ios --profile preview` |
| **TestFlight** | Build succeeds, ASC app record exists (`com.coazon.app`), submitted via `eas submit` or Transporter |
| **App Store submit** | Privacy Policy + Support URLs are **public HTTPS pages** (not only GitHub markdown), ASC medical questionnaire answered, screenshots + description ready |

**Current product code** is in good shape for an **internal / TestFlight** build once EAS project id + Apple credentials are set. It is **not** App Store–review ready until legal URLs are hosted and ASC metadata is complete.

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
   - Privacy Policy → replace GitHub blob with a hosted page (see `docs/PRIVACY_POLICY.md`).
   - Support URL → hosted page from `docs/SUPPORT.md`.
6. Update `mobile/constants/legal.ts` to the same final URLs.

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
