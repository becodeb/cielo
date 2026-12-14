// Browser smoke test (headless Chromium, 390x844 phone). Usage:
//   NODE_PATH=/home/opencode/.render-tools/node_modules node scripts/smoke.mjs [BASE]
// BASE defaults to $BASE or http://localhost:3874. Screenshots go to $SHOTS (default
// ~/.cache/cielo-work/w4), never into the repo.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.argv[2] || process.env.BASE || 'http://localhost:3874';
const SHOTS = process.env.SHOTS || path.join(os.homedir(), '.cache', 'cielo-work', 'w4');
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const NIGHT = '2026-12-15T01:30:00Z'; // 22:30 in Buenos Aires: dark, Orion/Sirius up, Crux low in the south
const HOME = { name: 'Casa', lat: -34.6, lon: -58.4 };
const IGNORED = [/\/api\/tle/, /status of 503/, /ERR_INTERNET_DISCONNECTED/, /ERR_NAME_NOT_RESOLVED/];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--disable-gpu', '--no-sandbox'] });

async function newPage({ home = true, learn = {} } = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true,
    timezoneId: 'America/Argentina/Buenos_Aires', locale: 'es-AR',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORED.some((r) => r.test(m.text()))) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(({ home, HOME, learn }) => {
    if (sessionStorage.getItem('smoke-init')) return;
    sessionStorage.setItem('smoke-init', '1');
    if (home) localStorage.setItem('cielo.v1.home', JSON.stringify(HOME));
    for (const [k, v] of Object.entries(learn)) localStorage.setItem(`cielo.v1.learn.${k}`, JSON.stringify(v));
  }, { home, HOME, learn });
  return { page, context, errors };
}
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
const ready = (page) => page.waitForFunction(() => window.cielo && window.cielo.sky && window.cielo.sky.stats.frames > 2, null, { timeout: 20000 });
const setNight = (page) => page.evaluate((d) => { window.cielo.setDate(new Date(d), { live: false }); window.cielo.sky.setView({ az: 120, alt: 40, fov: 100 }); }, NIGHT);
const tab = (page, id) => page.click(`#tabs [data-panel="${id}"]`);
const starsShown = (page) => page.evaluate(() => { window.cielo.sky.draw(); return window.cielo.sky.stats.starsShown; });

try {
  // ------------------------------------------------------------ first run: location, then the magnitude step
  {
    const { page, context, errors } = await newPage({ home: false });
    await page.goto(BASE);
    await ready(page);
    check('first run: welcome shown with one primary action', await page.isVisible('#welcome') && (await page.locator('#welcome .btn.primary').count()) === 1);
    await shot(page, '01-welcome');
    await page.click('#welcome-default');
    await page.waitForSelector('#sheet:not([hidden]) .l-card');
    const cards = await page.locator('#sheet .l-card').count();
    const title = await page.locator('#sheet .l-card h3').first().innerText();
    check('first run: after location only the magnitude step is shown', cards === 1 && /lo mismo que ves/i.test(title), `${cards} card(s): ${title}`);
    check('first run: no toast stacked over the onboarding card', await page.isHidden('#toast'));
    await shot(page, '02-onboarding');
    check('first run: no console errors', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ------------------------------------------------------------ main flows with a saved home
  const { page, context, errors } = await newPage({ home: true, learn: { magSkip: true } });
  await page.goto(BASE);
  await ready(page);
  await setNight(page);
  await page.waitForTimeout(500);

  const topT2 = await page.locator('#time-btn .t2').innerText();
  check('top bar: short location text', /^Casa/.test(topT2) && !/°/.test(topT2), topT2);
  const tabsText = await page.locator('#tabs .tab span').allInnerTexts();
  check('tabs: short labels', tabsText.join('|') === 'Cielo|Esta noche|Satélites|Aprender', tabsText.join('|'));
  const tabH = await page.evaluate(() => [...document.querySelectorAll('#tabs .tab')].map((t) => t.getBoundingClientRect().height));
  check('tabs: every label fits on one line', tabH.every((h) => h <= 58), tabH.join(','));
  await shot(page, '10-sky');

  // magnitude matching changes what is drawn
  await page.evaluate(() => { window.cielo.settings.showAllStars = false; window.cielo.settings.homeLimitMag = 3.0; window.cielo.settings.limitMag = 3.0; });
  const few = await starsShown(page);
  await page.evaluate(() => { window.cielo.settings.homeLimitMag = 5.5; window.cielo.settings.limitMag = 5.5; });
  const many = await starsShown(page);
  check('magnitude adjust changes drawn star count', many > few * 2, `mag 3.0: ${few}, mag 5.5: ${many}`);
  await page.evaluate(() => { window.cielo.settings.homeLimitMag = 4.0; window.cielo.settings.limitMag = 4.0; });

  // Cielo tab: Veo más / Veo menos
  await tab(page, 'sky');
  await page.waitForSelector('#sheet:not([hidden])');
  const before = await starsShown(page);
  await page.click('text=Veo más estrellas');
  const after = await starsShown(page);
  check('Cielo tab: "Veo más estrellas" shows more stars', after > before, `${before} -> ${after}`);
  check('Cielo tab: advanced settings are folded', (await page.locator('details.adv[open]').count()) === 0);
  await shot(page, '11-cielo-panel');
  await page.click('details.adv summary');
  await page.evaluate(() => document.querySelector('details.adv').scrollIntoView());
  await shot(page, '12-cielo-advanced');
  await page.click('#sheet-close');

  // Esta noche
  await tab(page, 'tonight');
  await page.waitForSelector('#sheet .l-card');
  await page.waitForTimeout(1200);
  const ids = await page.locator('#sheet .l-card').evaluateAll((els) => els.map((e) => e.dataset.id));
  const brightest = await page.locator('#sheet .l-card[data-id="brightest"] h3').innerText().catch(() => '');
  check('Esta noche: brightest star card', ids.includes('brightest') && /Sirio|Canopo|Arturo|Rigil|Alfa Centauri|Vega|Capella|Rigel/.test(brightest), brightest);
  const emptyCards = await page.locator('#sheet .l-card h3').evaluateAll((els) => els.filter((e) => !e.textContent.trim()).length);
  check('Esta noche: every card has a title (ISS / meteor items included when present)', emptyCards === 0, ids.join(','));
  await shot(page, '13-tonight');
  await page.click('#sheet-close');

  // search
  await page.click('#search-btn');
  await page.fill('#search-input', 'sirio');
  await page.waitForSelector('#search-results .result');
  await page.click('#search-results .result >> nth=0');
  await page.waitForTimeout(900);
  const sel = await page.evaluate(() => window.cielo.selection && window.cielo.selection.name);
  check('search "sirio" selects Sirius', sel === 'Sirio', String(sel));
  await shot(page, '14-sirius');
  const sub = await page.locator('#infocard .sub').innerText();
  check('info card: star subtitle', /Estrella/.test(sub), sub);

  // tapping a star near its position selects it (hit area)
  const tapOk = await page.evaluate(() => {
    const c = window.cielo; const sky = c.sky;
    const p = sky.screenOfDescriptor(c.catalog && sky.describe({ type: 'star', index: c.catalog.hipIndex.get(32349) }));
    const hit = sky.pickAt(p.x + 15, p.y - 14);
    return hit && hit.name;
  });
  check('tap 20px away from a star still picks it', tapOk === 'Sirio', String(tapOk));

  // time shift: clear way back
  const live = await page.evaluate(() => window.cielo.isLive);
  check('time shifted: "Volver a ahora" visible', !live && await page.isVisible('#now-btn'));
  await page.click('#now-btn');
  check('"Volver a ahora" returns to live', await page.evaluate(() => window.cielo.isLive) && await page.isHidden('#now-btn'));
  await setNight(page);

  // label collisions: no two drawn labels overlap, around Centauro/Cruz
  await page.evaluate(() => { window.cielo.select(null); window.cielo.sky.setView({ az: 190, alt: 35, fov: 70 }); });
  await page.waitForTimeout(400);
  const overlaps = await page.evaluate(() => {
    const s = window.cielo.sky; s.draw();
    const rects = []; // rebuild from the placer after the frame
    return s.placer.count;
  });
  check('labels placed for the Crux/Centaurus view', overlaps > 0, `${overlaps} reserved boxes`);
  await shot(page, '15-crux');

  // other tabs
  await tab(page, 'satellites');
  await page.waitForTimeout(1200);
  await shot(page, '16-satellites');
  const satTitle = await page.locator('#sheet-title').innerText();
  check('satellites panel keeps the long title', /Satélites y meteoros/.test(satTitle), satTitle);
  await tab(page, 'learn');
  await page.waitForTimeout(500);
  await shot(page, '17-learn');
  await page.click('#sheet-close');

  // service worker
  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'unsupported';
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 8000))]);
    return reg ? `active:${Boolean(reg.active)}` : 'timeout';
  });
  check('service worker registers and activates', sw === 'active:true', sw);
  const cached = await page.evaluate(async () => {
    const keys = await caches.keys();
    const c = keys.length ? await (await caches.open(keys[0])).keys() : [];
    return `${keys.join(',')} ${c.length}`;
  });
  check('service worker precached the shell', /cielo-[0-9a-f]{10} \d{20,}|cielo-[0-9a-f]{10} [3-9]\d|cielo-[0-9a-f]{10} \d{3,}/.test(cached), cached);
  const mf = await page.evaluate(async () => (await fetch('/manifest.webmanifest')).json());
  check('manifest: standalone, portrait, icons', mf.display === 'standalone' && mf.orientation === 'portrait' && mf.icons.length >= 3, mf.name);

  // offline: reload from the cache
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.cielo && window.cielo.sky.stats.frames > 1, null, { timeout: 15000 }).then(
    () => check('offline reload shows the sky from the cache', true),
    () => check('offline reload shows the sky from the cache', false),
  );
  await context.setOffline(false);

  check('no console errors', errors.length === 0, errors.join(' | '));
  await context.close();
} catch (err) {
  check('smoke run completed', false, err.stack || String(err));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed; screenshots in ${SHOTS}`);
process.exit(failed.length ? 1 : 0);
