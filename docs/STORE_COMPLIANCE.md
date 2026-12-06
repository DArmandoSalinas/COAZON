# Store compliance answers

Match the privacy policy. If a store form and the policy disagree, fix the policy with counsel before changing the answer.

## Category

Health & Fitness. Not Medical.

## App Store privacy nutrition label (working answers)

| Data | Linked to the user | Used for tracking | Purpose |
|---|---|---|---|
| Email, name | Yes | No | App functionality |
| Health (the logs they enter) | Yes | No | App functionality |
| Photos (prescription, only if they use AI) | Yes, transient | No | App functionality |
| Crash data (Sentry; app 1.1 and later, not build 8) | Yes | No | App functionality. No health values in the event |
| Purchases | Not collected in v1 | No | — |

No tracking. No third-party advertising. No data used to track across apps.

## Google Play Data safety (working answers)

Data is collected. It is not sold. It is not shared for advertising. Health info, personal info, and photos (optional AI) are collected for app functionality. Users can request deletion in the app and at the web URL below. Encryption in transit: yes (HTTPS). Encryption at rest: confirm the Railway Postgres setting before answering "yes" on the form.

## Deletion

- In the app: Más → Privacidad y datos → Eliminar cuenta (password).
- On the web: `https://coazon.app/legal/delete-account.html` once the domain exists. Until then the same page is served at `{API}/legal/delete-account.html`.

## Review notes

Full text in `mobile/store.config.js` (`review.notes`). Not a medical device. Logging and reminders. Alerts are deterministic and use limits the person set. AI is optional and off by default. Demo account: appreview@coazon.app in production (US, sample data); the password lives only in `~/coazon_qa/app_review_demo.txt` on Diego's Mac and in App Store Connect.

## Availability and price

Free. Mexico and United States only (v1 launch scope, see LAUNCH_REGIONS.md).

Put the consumer health data policy URL in the store description:

`https://coazon.app/legal/consumer-health-data.html`

## This release

Permission strings changed, so it needs a new EAS build. An OTA update is not enough. Run `alembic upgrade head` on production, sync `legal/` to `backend/legal/`, and redeploy the API before submitting the build.
