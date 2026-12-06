# coazon-web

Marketing site for https://coazon.app (Spanish at `/`, English at `/en/`). Vercel project `coazon-web`, team MasdasAI. Root directory is this folder. Static files only: no framework, no cookies, no analytics, no third-party requests.

## Edit and build

Sources:

- `src/copy.mjs`: all text, ES and EN. Keys must match.
- `src/config.mjs`: site URL, contact email, and the App Store switch.
- `styles.css`, `main.js`: hand-written. `main.js` only adds the gallery arrows and a one-time language hint. The page works without it.
- `tools/build.mjs`: writes `index.html`, `en/index.html`, `404.html`, `sitemap.xml`, `robots.txt`, `site.webmanifest`. Don't edit those files by hand.

```bash
node web/tools/build.mjs           # regenerate
node web/tools/build.mjs --check   # CI: ES/EN parity, content rules, outputs up to date
```

`styles.css` and `main.js` are linked with a content hash (`?v=`) and served `immutable`, so a rebuild busts the cache.

Social cards (`assets/og/og-{es,en}.jpg`, 1200×630) are rendered from the real screenshots with `CHROME_PATH=/path/to/chrome node web/tools/og.mjs` (needs `playwright-core`).

## When the app goes live in the App Store

1. In `src/config.mjs`, set `APP_STORE_ID = '6793733329'`.
2. Optional: put Apple's official badges at `assets/badges/app-store-es-mx.svg` and `assets/badges/app-store-en-us.svg` (from https://tools.applemarketingtools.com). If they're there, the build uses them. If not, it uses a plain text button.
3. `node web/tools/build.mjs`, commit, deploy.

This turns on the store links (mx storefront for ES, us for EN), the Safari Smart App Banner (`apple-itunes-app`), and `installUrl` in the JSON-LD. Until then the page shows "Pronto en el App Store / Coming soon to the App Store" and has no store links.

## Legal pages

`/legal/*` is rewritten to the Railway API. The files there are the output of `python backend/legal_render.py` (`legal/*.html` templates plus `legal/operator.json` → `backend/legal/*.html`). The site keeps no second copy. To change them, edit the templates, render, and redeploy the API.

## Deploy

`.vercelignore` keeps `src/`, `tools/` and this README out of the upload.

```bash
cd web && vercel deploy --scope masdasai          # preview
cd web && vercel deploy --prod --scope masdasai   # production
```

## Local

```bash
cd web && python3 -m http.server 8899
```

`/legal/*` only resolves on Vercel. The local static server has no rewrite.
