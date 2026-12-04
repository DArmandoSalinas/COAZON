# coazon-web

Marketing site for https://coazon.app. Vercel project `coazon-web`, team MasdasAI. Root directory is this folder.

## Legal pages

`/legal/*` is rewritten to the Railway API. The files there are the output of `python backend/legal_render.py` (`legal/*.html` templates plus `legal/operator.json` → `backend/legal/*.html`). The site does not keep a second copy. Change the templates, render, and redeploy the API. Redeploy this project when `web/` changes.

Do not run `vercel deploy --prod` unless Diego asks. Preview:

```bash
cd web && vercel deploy --scope masdasai
```

The App Store link and `apple-itunes-app` use app id `000000000` until the real id exists.

## Local

```bash
cd web && python3 -m http.server 8899
```

`/legal/*` only resolves on Vercel, because the rewrite is not in the local static server.
