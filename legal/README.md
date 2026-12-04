# COAZON legal pages

Hosted by the FastAPI backend at `/legal/` on Railway (same pattern as ARMATUS).

## Files

- `privacy.html` — Privacy Policy (ES + EN)
- `support.html` — Support / account recovery (ES + EN)
- `index.html` — Legal home

## Deploy

Railway only uploads `backend/`. `legal/*.html` are templates with `[[TOKEN]]`
placeholders; the operator details live in one file, `legal/operator.json`
(one line per value, `null` = still pending). Publish with:

```bash
python backend/legal_render.py          # writes backend/legal/*.html and mobile/constants/operator.ts
python backend/legal_render.py --check  # CI/pytest: fails if outputs are stale
# then redeploy the backend service (and ship the app for the in-app notice)
```

Never edit `backend/legal/*.html` by hand. Never put the App Review demo
password in `operator.json`; it lives only in App Store Connect.

Verify after deploy:

```bash
curl -sI https://api-production-5ee0.up.railway.app/legal/privacy.html
curl -sI https://api-production-5ee0.up.railway.app/legal/support.html
```

App Store Connect and in-app links should use those HTTPS URLs.
