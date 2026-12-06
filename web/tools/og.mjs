#!/usr/bin/env node
// Renders the 1200x630 social cards (assets/og/og-{es,en}.jpg) from real app screenshots.
// Needs playwright-core and a Chrome binary (CHROME_PATH). Then run build.mjs.
//   CHROME_PATH=/usr/bin/google-chrome node web/tools/og.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { COPY } from '../src/copy.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const b64 = (p) => readFileSync(join(ROOT, p)).toString('base64');
const font = b64('assets/fonts/fraunces-latin.woff2');
const HEART = 'M32 56C32 56 6 41.5 6 23.5C6 14.9 12.9 8 21.5 8C26.3 8 30.6 10.4 32 14.2C33.4 10.4 37.7 8 42.5 8C51.1 8 58 14.9 58 23.5C58 41.5 32 56 32 56Z';

const html = (lang) => {
  const t = COPY[lang];
  const shot = (f) => `data:image/webp;base64,${b64(`assets/screens/v2/${lang}-${f}-720.webp`)}`;
  return `<!doctype html><html><head><style>
  @font-face{font-family:F;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:500 650}
  *{box-sizing:border-box}body{margin:0;width:1200px;height:630px;overflow:hidden;background:#f4efe6;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#1a1d21;position:relative}
  .rule{position:absolute;left:72px;top:64px;bottom:64px;width:3px;background:linear-gradient(#771617,rgba(119,22,23,.15));border-radius:3px}
  .lines{position:absolute;inset:0;background:repeating-linear-gradient(transparent 0 47px,rgba(11,124,124,.07) 47px 48px)}
  .copy{position:absolute;left:112px;top:84px;width:560px}
  .brand{display:flex;align-items:center;gap:14px;font-family:F;font-weight:600;letter-spacing:.16em;font-size:26px}
  h1{font-family:F;font-weight:600;font-size:66px;line-height:1.04;letter-spacing:-.03em;margin:44px 0 0}
  p{font-size:25px;line-height:1.4;color:#454d57;margin:24px 0 0;max-width:500px}
  .meta{position:absolute;left:112px;bottom:72px;font-size:20px;font-weight:600;color:#771617;letter-spacing:.08em;text-transform:uppercase}
  .phone{position:absolute;top:56px;width:250px;padding:8px;border-radius:40px;background:#121315;box-shadow:0 30px 60px -20px rgba(78,14,15,.35)}
  .phone img{display:block;width:100%;border-radius:32px}
  .p1{right:250px;transform:rotate(-4deg);top:70px}.p2{right:40px;transform:rotate(3deg);top:120px}
  </style></head><body><div class="lines"></div><div class="rule"></div>
  <div class="copy"><div class="brand"><svg width="40" height="40" viewBox="0 0 64 64"><path fill="#771617" d="${HEART}"/></svg>COAZON</div>
  <h1>${t.heroTitle}</h1><p>${t.heroLede}</p></div>
  <div class="meta">${t.heroEyebrow}</div>
  <div class="phone p1"><img src="${shot(t.shots[0][0])}"></div>
  <div class="phone p2"><img src="${shot(t.shots[2][0])}"></div>
  </body></html>`;
};

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
for (const lang of ['es', 'en']) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(html(lang), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(ROOT, `assets/og/og-${lang}.jpg`), type: 'jpeg', quality: 86 });
  await page.close();
  console.log(`assets/og/og-${lang}.jpg`);
}
await browser.close();
