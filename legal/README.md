# COAZON legal pages

Hosted by the FastAPI backend at `/legal/` on Railway (same pattern as ARMATUS).

## Files

- `privacy.html` — Privacy Policy (ES + EN)
- `support.html` — Support / account recovery (ES + EN)
- `index.html` — Legal home

## Deploy

Railway only uploads `backend/`. Keep HTML in sync:

```bash
cp legal/*.html backend/legal/
# then redeploy the backend service
```

Verify after deploy:

```bash
curl -sI https://api-production-5ee0.up.railway.app/legal/privacy.html
curl -sI https://api-production-5ee0.up.railway.app/legal/support.html
```

App Store Connect and in-app links should use those HTTPS URLs.
