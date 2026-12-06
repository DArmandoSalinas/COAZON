#!/usr/bin/env node
// Static site generator for coazon.app. No dependencies.
//   node web/tools/build.mjs          write the generated files
//   node web/tools/build.mjs --check  fail if copy keys differ between languages,
//                                     content rules are broken, or generated files are stale
// Generated (do not edit by hand): index.html, en/index.html, 404.html, sitemap.xml,
// robots.txt, site.webmanifest. Source: src/config.mjs, src/copy.mjs, styles.css, main.js.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_STORE_ID, CONTACT_EMAIL, COPYRIGHT, SITE, STOREFRONT } from '../src/config.mjs';
import { COPY } from '../src/copy.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
const LANGS = ['es', 'en'];
const PATHS = { es: '/', en: '/en/' };
// In-page links use URLs that never had a redirect, so a browser that cached an old
// permanent redirect for / or /en/ still lands on the right page. Canonical and hreflang keep PATHS.
const SWITCH = { es: '/?lang=es', en: '/en/?lang=en' };
const LIVE = typeof APP_STORE_ID === 'string' && /^\d{6,}$/.test(APP_STORE_ID);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hash = (file) => createHash('sha256').update(readFileSync(join(ROOT, file))).digest('hex').slice(0, 10);
const asset = (file) => `/${file}?v=${hash(file)}`;
const storeUrl = (lang) => `https://apps.apple.com/${STOREFRONT[lang]}/app/coazon/id${APP_STORE_ID}`;
const badgeFile = (lang) => `assets/badges/app-store-${lang === 'es' ? 'es-mx' : 'en-us'}.svg`;

const LEGAL = [
  ['privacy', '/legal/privacy.html'],
  ['terms', '/legal/terms.html'],
  ['health', '/legal/health-consent.html'],
  ['ai', '/legal/ai.html'],
  ['consumer', '/legal/consumer-health-data.html'],
  ['aviso', '/legal/aviso-privacidad.html'],
  ['support', '/legal/support.html'],
  ['delete', '/legal/delete-account.html'],
];

const HEART = 'M32 56C32 56 6 41.5 6 23.5C6 14.9 12.9 8 21.5 8C26.3 8 30.6 10.4 32 14.2C33.4 10.4 37.7 8 42.5 8C51.1 8 58 14.9 58 23.5C58 41.5 32 56 32 56Z';

// 24px stroke icons (drawn for this site).
const ICONS = [
  '<path d="M12 20.5s-7.5-4.3-7.5-10A4.3 4.3 0 0 1 12 7.7a4.3 4.3 0 0 1 7.5 2.8c0 5.7-7.5 10-7.5 10Z"/><path d="M6.5 12.5h3l1.3-2.5 2.2 5 1.4-2.5h3.1"/>',
  '<rect x="3.2" y="8.6" width="17.6" height="6.8" rx="3.4" transform="rotate(-35 12 12)"/><path d="m9.1 8.1 5.8 7.8"/>',
  '<path d="M12 3.5 5 6.3v5.4c0 4.4 3 7.6 7 8.8 4-1.2 7-4.4 7-8.8V6.3Z"/><path d="m9 12 2.1 2.1L15.2 10"/>',
  '<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20Z"/><path d="M14 3.5V8h4"/><path d="M9.5 12.5h5M9.5 16h5"/>',
  '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19.5c.5-3.2 2.7-5 5.5-5s5 1.8 5.5 5"/><circle cx="16.8" cy="9.5" r="2.4"/><path d="M15.6 14.6c2.6-.3 4.6 1.4 5 4.4"/>',
  '<path d="M12 3.5 13.7 9 19 10.7 13.7 12.4 12 18l-1.7-5.6L5 10.7 10.3 9Z"/><path d="M18.5 3.5v3M17 5h3"/>',
];
const icon = (i) => `<svg class="icon" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">${ICONS[i]}</svg>`;

function storeCta(lang, t, variant) {
  if (LIVE) {
    if (existsSync(join(ROOT, badgeFile(lang)))) {
      return `<a class="badge-link" href="${storeUrl(lang)}" rel="noopener"><img src="/${badgeFile(lang)}" width="${variant === 'lg' ? 180 : 150}" height="${variant === 'lg' ? 60 : 50}" alt="${esc(t.storeLiveAlt)}" /></a>`;
    }
    return `<a class="store" href="${storeUrl(lang)}" rel="noopener"><span><small>${esc(t.storeLiveSmall)}</small><strong>App Store</strong></span></a>`;
  }
  return `<p class="store store--soon"><span class="store-dot" aria-hidden="true"></span><span><small>${esc(t.storeSoonSmall)}</small><strong>${esc(t.storeSoonBig)}</strong></span></p>`;
}

function jsonLd(lang, t) {
  const app = {
    '@type': 'MobileApplication',
    '@id': `${SITE}/#app`,
    name: 'COAZON',
    operatingSystem: 'iOS',
    applicationCategory: 'HealthApplication',
    description: t.description,
    inLanguage: ['es', 'en'],
    image: `${SITE}/assets/brand/icon-512.png`,
    url: `${SITE}${PATHS[lang]}`,
    offers: { '@type': 'Offer', price: '0', priceCurrency: lang === 'es' ? 'MXN' : 'USD' },
  };
  if (LIVE) app.installUrl = storeUrl(lang);
  const graph = [
    { '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: 'COAZON', inLanguage: ['es', 'en'] },
    { '@type': 'WebPage', '@id': `${SITE}${PATHS[lang]}#page`, url: `${SITE}${PATHS[lang]}`, name: t.title, description: t.description, inLanguage: lang, isPartOf: { '@id': `${SITE}/#website` }, about: { '@id': `${SITE}/#app` } },
    app,
    { '@type': 'FAQPage', '@id': `${SITE}${PATHS[lang]}#faq`, inLanguage: lang, mainEntity: t.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ];
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}

function head(lang, t, { title, description, path, noindex = false }) {
  const other = lang === 'es' ? 'en' : 'es';
  const og = `${SITE}/assets/og/og-${lang}.jpg`;
  return `<!doctype html>
<html lang="${t.htmlLang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
${noindex ? '  <meta name="robots" content="noindex" />\n' : `  <link rel="canonical" href="${SITE}${path}" />
  <link rel="alternate" hreflang="es" href="${SITE}${PATHS.es}" />
  <link rel="alternate" hreflang="en" href="${SITE}${PATHS.en}" />
  <link rel="alternate" hreflang="x-default" href="${SITE}${PATHS.es}" />
`}  <meta name="theme-color" content="#F4EFE6" />
  <meta name="color-scheme" content="light" />
  <meta name="format-detection" content="telephone=no" />
${LIVE && !noindex ? `  <meta name="apple-itunes-app" content="app-id=${APP_STORE_ID}" />\n` : ''}  <link rel="preload" href="/assets/fonts/fraunces-latin.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="stylesheet" href="${asset('styles.css')}" />
  <link rel="icon" href="/favicon.ico" sizes="48x48" />
  <link rel="icon" href="/assets/brand/favicon.svg" type="image/svg+xml" />
  <link rel="apple-touch-icon" href="/assets/brand/apple-touch-icon.png" />
  <link rel="manifest" href="/site.webmanifest" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="COAZON" />
  <meta property="og:locale" content="${t.ogLocale}" />
  <meta property="og:locale:alternate" content="${COPY[other].ogLocale}" />
  <meta property="og:url" content="${SITE}${path}" />
  <meta property="og:title" content="${esc(t.ogTitle)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${og}" />
  <meta property="og:image:type" content="image/jpeg" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="${esc(t.ogImageAlt)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(t.ogTitle)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${og}" />
  <meta name="twitter:image:alt" content="${esc(t.ogImageAlt)}" />
${noindex ? '' : `  <script type="application/ld+json">${jsonLd(lang, t)}</script>\n`}  <script src="${asset('main.js')}" defer></script>
</head>`;
}

function brand(lang) {
  return `<a class="brand" href="${SWITCH[lang]}" aria-label="COAZON">
      <svg class="mark" viewBox="0 0 64 64" width="32" height="32" aria-hidden="true" focusable="false"><path fill="#771617" d="${HEART}" /></svg>
      <span class="wordmark">COAZON</span>
    </a>`;
}

function langSwitch(lang, t) {
  return `<nav class="lang" aria-label="${esc(t.langLabel)}">
        ${LANGS.map((l) => `<a class="lang-btn" href="${SWITCH[l]}" hreflang="${l}" lang="${l}" data-lang="${l}"${l === lang ? ' aria-current="page"' : ''}>${l.toUpperCase()}</a>`).join('\n        ')}
      </nav>`;
}

// Real simulator captures, made by tools/shots.py: AVIF first, WebP fallback, fixed size.
function shot(lang, key, alt, eager = false, sizes = '(max-width: 600px) 72vw, 260px') {
  const b = `/assets/screens/v3/${lang}-${key}`;
  return `<picture><source type="image/avif" srcset="${b}-360.avif 360w, ${b}-720.avif 720w" sizes="${sizes}" /><img src="${b}-360.webp" srcset="${b}-360.webp 360w, ${b}-720.webp 720w" sizes="${sizes}" width="360" height="782" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" alt="${esc(alt)}" /></picture>`;
}
const SHOT_KEYS = (t) => ['today', ...t.shots.map(([k]) => k), ...t.soonItems.map(([k]) => k)];

function page(lang) {
  const t = COPY[lang];
  const other = lang === 'es' ? 'en' : 'es';
  const header = `<header class="topbar">
    ${brand(lang)}
    <nav class="nav" aria-label="${esc(t.navLabel)}">
      <a href="#por-que">${esc(t.navWhy)}</a>
      <a href="#pantallas">${esc(t.navScreens)}</a>
      <a href="#version-1-1">${esc(t.navSoon)}</a>
      <a href="#familia">${esc(t.navFamily)}</a>
      <a href="#privacidad">${esc(t.navPrivacy)}</a>
      <a href="#preguntas">${esc(t.navFaq)}</a>
    </nav>
    <div class="topbar-end">
      ${langSwitch(lang, t)}
      ${LIVE ? `<a class="pill pill--dark" href="${storeUrl(lang)}" rel="noopener">${esc(t.headerLive)}</a>` : `<a class="pill" href="#descargar">${esc(t.headerSoon)}</a>`}
    </div>
  </header>`;

  const hero = `<section class="hero" aria-labelledby="hero-title">
      <div class="hero-copy">
        <p class="eyebrow">${esc(t.heroEyebrow)}</p>
        <h1 id="hero-title">${esc(t.heroTitle)}</h1>
        <p class="lede">${esc(t.heroLede)}</p>
        <ul class="points">${t.heroPoints.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
        <div class="hero-actions">
          ${storeCta(lang, t, 'lg')}
          <a class="text-link" href="#como">${esc(t.heroSecondary)} <span aria-hidden="true">→</span></a>
        </div>
        <p class="disclaimer">${esc(t.disclaimer)}</p>
      </div>
      <figure class="hero-visual">
        <div class="phone">${shot(lang, 'today', t.heroShotAlt, true)}</div>
        <div class="note note--reminder" aria-hidden="true">
          <p class="note-kicker">${esc(t.noteKicker)}</p>
          <p class="note-value">${esc(t.noteValue)}</p>
          <p class="note-body">${esc(t.noteBody)}</p>
        </div>
        <div class="note note--reading" aria-hidden="true">
          <p class="note-kicker">${esc(t.readingKicker)}</p>
          <p class="note-value">121<span>/75</span></p>
          <p class="note-body">${esc(t.readingNote)}</p>
        </div>
        <figcaption>${esc(t.heroShotCaption)}</figcaption>
      </figure>
    </section>`;

  const why = `<section class="section" id="por-que" aria-labelledby="why-title">
      <div class="section-head">
        <p class="eyebrow">${esc(t.whyEyebrow)}</p>
        <h2 id="why-title">${esc(t.whyTitle)}</h2>
        <p class="section-lede">${esc(t.whyLede)}</p>
      </div>
      <ul class="why">
        ${t.why.map(([h, p]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n        ')}
      </ul>
    </section>`;

  const soon = `<section class="section soon" id="version-1-1" aria-labelledby="soon-title">
      <div class="section-head">
        <p class="eyebrow">${esc(t.soonEyebrow)}</p>
        <h2 id="soon-title">${esc(t.soonTitle)}</h2>
        <p class="section-lede">${esc(t.soonLede)}</p>
      </div>
      <ul class="soon-list">
        ${t.soonItems.map(([k, h, p, alt]) => `<li class="soon-item"><div class="soon-shot">${shot(lang, k, alt, false, '(max-width: 600px) 60vw, 240px')}</div><div class="soon-copy"><p class="badge-soon">${esc(t.soonBadge)}</p><h3>${esc(h)}</h3><p>${esc(p)}</p></div></li>`).join('\n        ')}
      </ul>
    </section>`;

  const features = `<section class="section" id="funciones" aria-labelledby="feat-title">
      <div class="section-head">
        <p class="eyebrow">${esc(t.featEyebrow)}</p>
        <h2 id="feat-title">${esc(t.featTitle)}</h2>
        <p class="section-lede">${esc(t.featLede)}</p>
      </div>
      <ul class="cards">
        ${t.features.map(([h, p], i) => `<li class="card">${icon(i)}<h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n        ')}
      </ul>
    </section>`;

  const screens = `<section class="section" id="pantallas" aria-labelledby="shots-title">
      <div class="section-head section-head--row">
        <div>
          <p class="eyebrow">${esc(t.shotsEyebrow)}</p>
          <h2 id="shots-title">${esc(t.shotsTitle)}</h2>
        </div>
        <div class="gallery-nav" hidden>
          <button type="button" class="round" data-dir="-1" aria-label="${esc(t.shotsPrev)}"><span aria-hidden="true">←</span></button>
          <button type="button" class="round" data-dir="1" aria-label="${esc(t.shotsNext)}"><span aria-hidden="true">→</span></button>
        </div>
      </div>
      <ul class="gallery" aria-label="${esc(t.shotsLabel)}" tabindex="0">
        ${t.shots.map(([f, alt, cap]) => `<li><figure>${shot(lang, f, alt)}<figcaption>${esc(cap)}</figcaption></figure></li>`).join('\n        ')}
      </ul>
      <p class="disclaimer">${esc(t.shotsNote)}</p>
    </section>`;

  const how = `<section class="section" id="como" aria-labelledby="how-title">
      <div class="section-head">
        <p class="eyebrow">${esc(t.howEyebrow)}</p>
        <h2 id="how-title">${esc(t.howTitle)}</h2>
      </div>
      <ol class="steps">
        ${t.steps.map(([h, p]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n        ')}
      </ol>
    </section>`;

  const family = `<section class="section band" id="familia" aria-labelledby="fam-title">
      <div class="band-inner">
        <div class="band-copy">
          <p class="eyebrow eyebrow--light">${esc(t.famEyebrow)}</p>
          <h2 id="fam-title">${esc(t.famTitle)}</h2>
          <p class="section-lede">${esc(t.famLede)}</p>
        </div>
        <ul class="band-points">
          ${t.famPoints.map(([h, p]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n          ')}
        </ul>
      </div>
    </section>`;

  const privacy = `<section class="section" id="privacidad" aria-labelledby="priv-title">
      <div class="split">
        <div class="section-head">
          <p class="eyebrow">${esc(t.privEyebrow)}</p>
          <h2 id="priv-title">${esc(t.privTitle)}</h2>
          <p><a class="text-link" href="/legal/privacy.html">${esc(t.privLink)} <span aria-hidden="true">→</span></a></p>
        </div>
        <ul class="checks">
          ${t.privPoints.map((p) => `<li>${esc(p)}</li>`).join('\n          ')}
        </ul>
      </div>
      <p class="disclaimer">${esc(t.privNote)}</p>
    </section>`;

  const faq = `<section class="section" id="preguntas" aria-labelledby="faq-title">
      <div class="split">
        <div class="section-head">
          <p class="eyebrow">${esc(t.faqEyebrow)}</p>
          <h2 id="faq-title">${esc(t.faqTitle)}</h2>
        </div>
        <div class="faq">
          ${t.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n          ')}
        </div>
      </div>
    </section>`;

  const cta = `<section class="section cta" id="descargar" aria-labelledby="cta-title">
      <svg class="cta-mark" viewBox="0 0 64 64" width="56" height="56" aria-hidden="true" focusable="false"><path fill="#771617" d="${HEART}" /></svg>
      <h2 id="cta-title">${esc(t.ctaTitle)}</h2>
      ${storeCta(lang, t, 'lg')}
      <p class="cta-meta">${esc(t.ctaMeta)}</p>
    </section>`;

  const contact = `<section class="section contact" id="soporte" aria-labelledby="contact-title">
      <h2 id="contact-title">${esc(t.contactTitle)}</h2>
      <p>${esc(t.contactBody)}</p>
      <p><a class="mail" href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></p>
      <p><a href="/legal/support.html">${esc(t.contactSupport)}</a></p>
      <p class="disclaimer">${esc(t.emergency)}</p>
    </section>`;

  const footer = `<footer class="footer">
    <div class="footer-top">
      ${brand(lang)}
      ${langSwitch(lang, t)}
    </div>
    <nav aria-label="${esc(t.footLegal)}">
      ${LEGAL.map(([k, href]) => `<a href="${href}">${esc(t.foot[k])}</a>`).join('\n      ')}
    </nav>
    <p class="disclaimer">${esc(t.disclaimer)}</p>
    <p class="copyright">© ${esc(COPYRIGHT)}</p>
  </footer>`;

  const suggest = `<div class="suggest" id="lang-suggest" data-for="${other}" hidden>
    <p lang="${other}">${esc(COPY[other].langSuggest)}</p>
    <a class="pill pill--dark" href="${SWITCH[other]}" hreflang="${other}" lang="${other}" data-lang="${other}">${esc(COPY[other].langSuggestCta)}</a>
    <button type="button" class="round round--sm" data-dismiss aria-label="${esc(COPY[other].langSuggestClose)}"><span aria-hidden="true">×</span></button>
  </div>`;

  return `${head(lang, t, { title: t.title, description: t.description, path: PATHS[lang] })}
<body data-lang="${lang}">
  <a class="skip" href="#contenido">${esc(t.skip)}</a>
  ${header}
  <main id="contenido">
    ${hero}
    ${why}
    ${features}
    ${screens}
    ${soon}
    ${how}
    ${family}
    ${privacy}
    ${faq}
    ${cta}
    ${contact}
  </main>
  ${footer}
  ${suggest}
</body>
</html>
`;
}

function notFound() {
  const es = COPY.es;
  const en = COPY.en;
  return `${head('es', es, { title: `${es.nfTitle} · ${en.nfTitle} · COAZON`, description: es.nfBody, path: '/404', noindex: true })}
<body class="nf">
  <main class="nf-main" id="contenido">
    ${brand('es')}
    <h1>${esc(es.nfTitle)}</h1>
    <p>${esc(es.nfBody)}</p>
    <p class="nf-en" lang="en"><strong>${esc(en.nfTitle)}.</strong> ${esc(en.nfBody)}</p>
    <p class="nf-links"><a class="pill pill--dark" href="${SWITCH.es}">${esc(es.nfHome)}</a> <a class="pill" href="${SWITCH.en}" lang="en" hreflang="en">${esc(en.nfHome)}</a></p>
  </main>
</body>
</html>
`;
}

function sitemap() {
  const alt = LANGS.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${SITE}${PATHS[l]}"/>`).join('\n') + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}/"/>`;
  const pages = LANGS.map((l) => `  <url>\n    <loc>${SITE}${PATHS[l]}</loc>\n${alt}\n  </url>`);
  const legal = LEGAL.map(([, href]) => `  <url><loc>${SITE}${href}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${pages.join('\n')}
${legal.join('\n')}
</urlset>
`;
}

const robots = `User-agent: *
Allow: /

Sitemap: ${SITE}/sitemap.xml
`;

const manifest = JSON.stringify({
  name: 'COAZON',
  short_name: 'COAZON',
  description: COPY.es.description,
  lang: 'es',
  start_url: '/',
  display: 'browser',
  background_color: '#F4EFE6',
  theme_color: '#F4EFE6',
  icons: [
    { src: '/assets/brand/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/assets/brand/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/assets/brand/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
  ],
}, null, 2) + '\n';

// ---- checks ---------------------------------------------------------------
function shape(v) {
  if (Array.isArray(v)) return v.map(shape);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])]));
  return typeof v;
}
const errors = [];
if (JSON.stringify(shape(COPY.es)) !== JSON.stringify(shape(COPY.en))) errors.push('ES/EN copy keys or list lengths differ');
for (const lang of LANGS) {
  const text = JSON.stringify(COPY[lang]).toLowerCase();
  for (const banned of ['fully compliant', 'totalmente conforme', 'cumple totalmente', 'testimonial', '★']) {
    if (text.includes(banned)) errors.push(`${lang}: banned phrase "${banned}"`);
  }
  if (!COPY[lang].disclaimer.includes(lang === 'es' ? 'no es un dispositivo médico' : 'not a medical device')) errors.push(`${lang}: medical-device disclaimer missing`);
  for (const k of SHOT_KEYS(COPY[lang])) {
    for (const w of [360, 720]) for (const ext of ['avif', 'webp']) if (!existsSync(join(ROOT, `assets/screens/v3/${lang}-${k}-${w}.${ext}`))) errors.push(`missing screenshot ${lang}-${k}-${w}.${ext}`);
  }
  // Everything labeled as coming in 1.1 must say so.
  if (!/1\.1/.test(COPY[lang].soonBadge)) errors.push(`${lang}: soonBadge must name version 1.1`);
  if (!existsSync(join(ROOT, `assets/og/og-${lang}.jpg`))) errors.push(`missing assets/og/og-${lang}.jpg`);
}
if (APP_STORE_ID !== null && !LIVE) errors.push('APP_STORE_ID must be null or a numeric string');

const outputs = {
  'index.html': page('es'),
  'en/index.html': page('en'),
  '404.html': notFound(),
  'sitemap.xml': sitemap(),
  'robots.txt': robots,
  'site.webmanifest': manifest,
};
for (const html of [outputs['index.html'], outputs['en/index.html']]) {
  if (/id0{6,}|app-id=0{6,}/.test(html)) errors.push('placeholder App Store id in output');
  if (!LIVE && html.includes('apps.apple.com')) errors.push('store link present while APP_STORE_ID is null');
}

if (CHECK) {
  for (const [file, content] of Object.entries(outputs)) {
    const p = join(ROOT, file);
    if (!existsSync(p) || readFileSync(p, 'utf8') !== content) errors.push(`${file} is stale: run node web/tools/build.mjs`);
  }
} else if (!errors.length) {
  for (const [file, content] of Object.entries(outputs)) {
    mkdirSync(dirname(join(ROOT, file)), { recursive: true });
    writeFileSync(join(ROOT, file), content);
  }
}
if (errors.length) {
  console.error(errors.map((e) => `✗ ${e}`).join('\n'));
  process.exit(1);
}
console.log(`${CHECK ? 'checked' : 'built'} ${Object.keys(outputs).length} files · store ${LIVE ? `live (id ${APP_STORE_ID})` : 'coming soon'}`);
