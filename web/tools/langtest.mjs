// Click ES/EN back and forth from both pages, in Chromium and WebKit.
import { chromium, webkit } from 'playwright-core';
const BASE = process.env.BASE || 'http://127.0.0.1:8099';
const engines = [['chromium', () => chromium.launch({ executablePath: '/usr/bin/google-chrome' })]];
if (!process.env.NO_WEBKIT) engines.push(['webkit', () => webkit.launch()]);
let fail = 0;
for (const [name, launch] of engines) {
  const b = await launch(); const p = await b.newPage();
  if (process.env.STALE) {
    // Mimic a browser that cached old permanent redirects for the bare / and /en/ URLs.
    await p.route(u => { const x = new URL(u); return (x.pathname === '/' || x.pathname === '/en/') && !x.search && p.__staleOn; },
      r => r.fulfill({ status: 308, headers: { location: new URL(r.request().url()).pathname === '/' ? '/en/' : '/' } }));
  }
  const lang = async () => p.evaluate(() => document.documentElement.lang);
  const check = async (step, want, path) => {
    const l = await lang(); const u = new URL(p.url());
    const ok = l.startsWith(want) && u.pathname === path;
    if (!ok) fail++;
    console.log(`${name} ${ok ? 'OK ' : 'BAD'} ${step}: lang=${l} url=${p.url()}`);
  };
  for (const start of ['/', '/en/']) {
    p.__staleOn = false;
    await p.goto(BASE + start); await check(`open ${start}`, start === '/' ? 'es' : 'en', start);
    p.__staleOn = process.env.STALE === "1";
    for (let i = 0; i < 3; i++) {
      await Promise.all([p.waitForNavigation(), p.click('header a.lang-btn[data-lang="en"]')]); await check(`click EN #${i}`, 'en', '/en/');
      await Promise.all([p.waitForNavigation(), p.click('header a.lang-btn[data-lang="es"]')]); await check(`click ES #${i}`, 'es', '/');
    }
  }
  p.__staleOn = false;
  // the suggestion pill, both directions
  for (const [start, other, path] of [['/', 'en', '/en/'], ['/en/', 'es', '/']]) {
    await p.goto(BASE + start);
    const href = await p.getAttribute(`#lang-suggest a[data-lang="${other}"]`, 'href');
    await p.goto(new URL(href, BASE).href); await check(`suggest link from ${start} (${href})`, other, path);
  }
  console.log(name, 'saved choice:', await p.evaluate(() => localStorage.getItem('coazon-lang')));
  await b.close();
}
console.log(fail ? `FAIL ${fail}` : 'ALL OK'); process.exit(fail ? 1 : 0);
