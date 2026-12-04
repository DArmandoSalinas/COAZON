# coazon-web

Vercel project (MasdasAI team) for https://coazon.app. It holds no pages: `/legal/*` is rewritten to the Railway API, which serves `backend/legal/*.html` (rendered from `legal/` by `backend/legal_render.py`). `/` redirects to `/legal/`. www.coazon.app redirects to the apex.

Change legal text in `legal/`, render, redeploy Railway. Redeploy this project only if `vercel.json` changes: `cd web && vercel deploy --prod --scope masdasai`.
