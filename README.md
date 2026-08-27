# COAZON 💗

**Tu corazón, cuidado día a día. / Your heart, cared for every day.**

COAZON is a professional, bilingual (Spanish-first) heart-health companion. It
turns a doctor's prescription into a living care plan: flexible medication
reminders, a guided blood-pressure / vitals diary with trend graphs,
deterministic red-flag alarms, and a doctor-ready report for the next visit.

> **Not medical advice.** COAZON is a logging and reminder tool. It never
> diagnoses, recommends, or prescribes. Any AI feature is strictly bounded and
> always defers to your doctor.

---

## Monorepo layout

```
COAZON/
├── mobile/     # Expo / React Native app (iOS + Android), TypeScript
└── backend/    # FastAPI + SQLAlchemy + PostgreSQL API
```

## Tech stack

| Layer     | Stack |
|-----------|-------|
| Mobile    | Expo 54, React Native 0.81, React 19, TypeScript, Expo Router 6 |
| Charts/UI | react-native-svg, custom light design system (`constants/theme.ts`) |
| i18n      | Custom ES/EN layer with device-locale detection |
| Backend   | FastAPI, SQLAlchemy 2.0, PostgreSQL (Railway), JWT auth |

## Getting started

### Backend

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # dev defaults use local SQLite
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

Health check: `curl http://127.0.0.1:8000/health`

### Mobile

```bash
cd mobile
npm install
cp .env.example .env          # point EXPO_PUBLIC_API_URL at the backend
npm run start:clear
```

- **iOS Simulator on this Mac:** `EXPO_PUBLIC_API_URL=http://127.0.0.1:8000`
- **Physical phone on Wi-Fi:** use your Mac's LAN IP (`http://192.168.x.x:8000`)
- In dev you can also leave `EXPO_PUBLIC_API_URL` unset — the app derives the host from Expo's dev server.

### Tests & checks

```bash
cd backend && .venv/bin/python -m pytest    # backend API tests
cd mobile && npm run typecheck              # strict TS across the app
```

## Deploying

See [PRODUCTION_NOTES.md](./PRODUCTION_NOTES.md) for the Railway (backend) +
EAS (mobile) checklist, required environment variables, and the invariants to
preserve (deterministic alarms, AI degradation, ES/EN parity).

## Roadmap

- **M0 — Foundation** ✅ scaffold, design system, auth, i18n, navigation, DB schema
- **M1 — Meds core** ✅ medication builder + flexible scheduler + notifications
- **M2 — Metrics core** ✅ guided BP flow, weight/HR/glucose entries
- **M3 — Graphs** ✅ trend charts with clinical zones
- **M4 — Safety** ✅ deterministic alarm engine + emergency center
- **M5 — Report** ✅ doctor-ready PDF + studies/appointments
- **M6 — AI layer** ✅ bounded prescription OCR, NL logging, descriptive summaries
- **M7 — Polish & ship** 🚧 accessibility, legal pages on API host, App Store metadata

## Legal URLs (App Store)

Served by the Railway API (same pattern as ARMATUS):

- Privacy: `https://api-production-5ee0.up.railway.app/legal/privacy.html`
- Support: `https://api-production-5ee0.up.railway.app/legal/support.html`

After editing HTML in `legal/`, sync with `cp legal/*.html backend/legal/` and redeploy the backend.

## Scope (v1)

Single patient, bilingual from day one.
