# Launch report

Draft status. This note does not say the product meets every law.

## What changed

Marketing site in `web/`, Spanish by default, English with the ES/EN control. Notebook layout, heart mark, diary line, features, three steps, privacy, questions, privacy@coazon.app, and footer links to every legal page. App Store badge and `apple-itunes-app` use placeholder id `000000000`.

Legal pages stay a rewrite from `/legal/*` to the Railway API. That API serves `backend/legal/*.html`, which `backend/legal_render.py` writes from `legal/*.html` and `legal/operator.json`. The site does not keep a second copy.

Local Lighthouse on `http://127.0.0.1:8901/` (headless): performance 100, accessibility 100, best practices 100, SEO 100.

Welcome copy no longer says the app supports heart care. It says the diary, reminders, and a summary for the doctor.

`docs/ROADMAP.md` ranks later work. Items that need a new consent or a lawyer are listed and were not built.

## Preview URL

Not deployed. `vercel whoami` returned `login_required` (the saved login expired). A preview, not production, is:

```bash
cd web
npx vercel login --scope masdasai
npx vercel deploy --yes --scope masdasai --project coazon-web
```

Do not add `--prod` unless you mean to replace https://coazon.app.

## Screenshots

`marketing/screenshots/en/01-welcome.png` is the sign-in screen on iPhone 17 Pro, 1206×2622, status bar 9:41, full battery. Required store sizes and Spanish shots are not done. Maestro flows in `~/coazon_qa` were not re-run in this pass. Expo was not running, and those flows include account deletion, so they should not be pointed at production by accident.

## Tests

Claims scan includes `web/index.html`, `web/main.js`, and `marketing/`. Re-run `cd backend && .venv/bin/python -m pytest` and `cd mobile && npm run typecheck && npm test` before you treat the tree as green. The claims file passed after the site and the welcome line.

## Still yours

1. Sign the processor DPAs. Confirm OpenAI training is off and Railway encryption at rest is on, and write down the date.
2. Appoint the EU and UK representatives. `[[EU_REPRESENTATIVE]]` and `[[UK_REPRESENTATIVE]]` are still empty. Do not enable those store regions before that.
3. Professional review of the legal HTML, starting with the SABG July 2026 checkbox point in `docs/LEGAL_REVIEW_CHECKLIST.md`.
4. Push, then redeploy Railway. Alembic head is `e7a2b4c6d8f1`. Stamp `a762584f3328` first only if that production database was never stamped. Then `alembic upgrade head`.
5. A new EAS build after the API is redeployed. Permission strings and the iOS privacy manifest are native.
6. App Store submission, after the real app id replaces `000000000` on the site and the demo account placeholders are filled: `[[DEMO_ACCOUNT_EMAIL]]`, `[[DEMO_ACCOUNT_PASSWORD]]`. Also still open: `[[ADDRESS]]`, `[[DPO_OR_PRIVACY_OFFICER]]`.

These six are not done.
