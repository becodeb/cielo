import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp, createTleService, parseTle, mergeTle } from '../server.js';

const ISS = ['ISS (ZARYA)', '1 25544U 98067A   24001.50000000  .00016717  00000-0  10270-3 0  9005', '2 25544  51.6400 208.9163 0006317  69.9862  25.2906 15.49560532    10'];
const HST = ['HST', '1 20580U 90037B   24001.50000000  .00001000  00000-0  50000-4 0  9991', '2 20580  28.4700 100.0000 0002500  50.0000 310.0000 15.09000000    10'];
const CSS = ['CSS (TIANHE)', '1 48274U 21035A   24001.50000000  .00020000  00000-0  20000-3 0  9990', '2 48274  41.4700 100.0000 0005000  50.0000 310.0000 15.60000000    10'];
const tleText = (...sats) => sats.map((s) => s.join('\r\n')).join('\r\n') + '\r\n';

async function listen(app) {
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${app.address().port}`;
}

async function withServer(opts, fn) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cielo-test-'));
  const calls = [];
  const state = { fail: false, now: 1_000_000 };
  const fetcher = async (url) => {
    calls.push(url);
    if (state.fail) throw new Error('network down');
    return url.includes('GROUP=stations') ? tleText(ISS, CSS) : tleText(ISS, HST);
  };
  const tle = createTleService({ fetcher, dataDir, now: () => state.now, ...opts });
  const app = createApp({ tle });
  const base = await listen(app);
  try {
    await fn({ base, calls, state, dataDir, tle });
  } finally {
    await new Promise((r) => app.close(r));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
}

test('GET /health returns ok', async () => {
  await withServer({}, async ({ base }) => {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'ok');
  });
});

test('static: html is no-cache with correct MIME, js is served as javascript, 404 and traversal are handled', async () => {
  await withServer({}, async ({ base }) => {
    const html = await fetch(`${base}/`);
    assert.equal(html.status, 200);
    assert.match(html.headers.get('content-type'), /^text\/html/);
    assert.equal(html.headers.get('cache-control'), 'no-cache');
    const js = await fetch(`${base}/js/app.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);
    const vendor = await fetch(`${base}/vendor/satellite.js/LICENSE.md`);
    assert.match(vendor.headers.get('cache-control'), /max-age=604800/);
    assert.equal((await fetch(`${base}/nope.txt`)).status, 404);
    const raw = await new Promise((resolve, reject) => {
      import('node:http').then(({ default: http }) => {
        const u = new URL(base);
        http.get({ host: u.hostname, port: u.port, path: '/../server.js' }, (r) => {
          r.resume();
          resolve(r.statusCode);
        }).on('error', reject);
      });
    });
    assert.ok(raw === 403 || raw === 404);
    const etag = html.headers.get('etag');
    const again = await fetch(`${base}/`, { headers: { 'if-none-match': etag } });
    assert.equal(again.status, 304);
  });
});

test('parseTle and mergeTle dedupe by NORAD id', () => {
  const a = parseTle(tleText(ISS, HST));
  const b = parseTle(tleText(ISS, CSS));
  assert.equal(a.length, 2);
  assert.deepEqual(Object.keys(a[0]), ['name', 'line1', 'line2']);
  assert.equal(mergeTle([a, b]).length, 3);
});

test('/api/tle merges both groups, dedupes and caches (one fetch pair)', async () => {
  await withServer({}, async ({ base, calls, dataDir }) => {
    const res = await fetch(`${base}/api/tle`);
    assert.equal(res.status, 200);
    const sats = await res.json();
    assert.deepEqual(sats.map((s) => s.name).sort(), ['CSS (TIANHE)', 'HST', 'ISS (ZARYA)']);
    assert.equal(calls.length, 2);
    await fetch(`${base}/api/tle`);
    assert.equal(calls.length, 2, 'second request served from memory');
    const disk = JSON.parse(await fs.readFile(path.join(dataDir, 'tle.json'), 'utf8'));
    assert.equal(disk.sats.length, 3);
  });
});

test('/api/tle: one in-flight fetch for concurrent requests', async () => {
  await withServer({}, async ({ base, calls }) => {
    await Promise.all([1, 2, 3, 4].map(() => fetch(`${base}/api/tle`).then((r) => r.json())));
    assert.equal(calls.length, 2);
  });
});

test('/api/tle: refreshes after TTL and serves stale data if CelesTrak fails', async () => {
  await withServer({}, async ({ base, calls, state }) => {
    await fetch(`${base}/api/tle`).then((r) => r.json());
    state.now += 7 * 3600 * 1000;
    state.fail = true;
    const res = await fetch(`${base}/api/tle`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-tle-stale'), '1');
    assert.equal((await res.json()).length, 3);
    const before = calls.length;
    await fetch(`${base}/api/tle`);
    assert.equal(calls.length, before, 'no hammering during the retry backoff');
    state.fail = false;
    state.now += 20 * 60 * 1000;
    const ok = await fetch(`${base}/api/tle`);
    assert.equal(ok.headers.get('x-tle-stale'), '0');
  });
});

test('/api/tle: 503 when nothing is cached and upstream fails; disk cache survives restart', async () => {
  await withServer({}, async ({ base, state }) => {
    state.fail = true;
    const res = await fetch(`${base}/api/tle`);
    assert.equal(res.status, 503);
  });
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cielo-test-'));
  try {
    const first = createTleService({ fetcher: async () => tleText(ISS), dataDir, sources: ['a'] });
    await first.get();
    const second = createTleService({ fetcher: async () => { throw new Error('down'); }, dataDir, sources: ['a'], ttlMs: 0 });
    const got = await second.get();
    assert.equal(got.stale, true);
    assert.equal(got.sats.length, 1);
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

// ---- versioned assets / PWA files
import { computeBuild, createBuildInfo, applyTemplate } from '../server.js';

async function tmpPublic(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cielo-pub-'));
  for (const [rel, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), text);
  }
  return dir;
}

const PUB = {
  'index.html': '<link rel="stylesheet" href="/v/__BUILD__/css/a.css"><script type="module" src="/v/__BUILD__/js/a.js"></script>',
  'sw.js': "const BUILD = '__BUILD__'; const PRECACHE = \"__PRECACHE__\";",
  'manifest.webmanifest': '{"icons":[{"src":"/v/__BUILD__/i.png"}]}',
  'css/a.css': 'body{}',
  'js/a.js': 'export const a = 1;',
  'README.md': 'not precached',
};

test('computeBuild: stable for the same bytes, changes with content or paths', async () => {
  const dir = await tmpPublic(PUB);
  try {
    const b1 = computeBuild(dir);
    assert.match(b1, /^[0-9a-f]{10}$/);
    assert.equal(computeBuild(dir), b1);
    await fs.writeFile(path.join(dir, 'js/a.js'), 'export const a = 2;');
    const b2 = computeBuild(dir);
    assert.notEqual(b2, b1);
    await fs.rename(path.join(dir, 'js/a.js'), path.join(dir, 'js/b.js'));
    assert.notEqual(computeBuild(dir), b2);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('createBuildInfo: picks up edits and lists the precache without templated or text files', async () => {
  const dir = await tmpPublic(PUB);
  try {
    const info = createBuildInfo(dir);
    const first = info.get();
    assert.deepEqual(first.precache, ['css/a.css', 'js/a.js']);
    assert.equal(info.get().build, first.build);
    await new Promise((r) => setTimeout(r, 15));
    await fs.writeFile(path.join(dir, 'css/a.css'), 'body{color:red}');
    assert.notEqual(info.get().build, first.build);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('applyTemplate fills the build id and the precache list', () => {
  const out = applyTemplate(PUB['sw.js'], { build: 'abc1234567', precache: ['js/a.js'] });
  assert.equal(out, "const BUILD = 'abc1234567'; const PRECACHE = [\"/v/abc1234567/js/a.js\"];");
});

test('server: index/sw/manifest are templated and /v/<build>/ assets are immutable', async () => {
  const dir = await tmpPublic(PUB);
  const app = createApp({ publicDir: dir, tle: { get: async () => ({ sats: [], fetchedAt: 0, stale: false }) } });
  const base = await listen(app);
  try {
    const build = computeBuild(dir);
    const html = await fetch(`${base}/`);
    assert.equal(html.headers.get('x-cielo-build'), build);
    const text = await html.text();
    assert.ok(text.includes(`/v/${build}/js/a.js`) && !text.includes('__BUILD__'));
    // the same templated page under /index.html
    assert.equal(await (await fetch(`${base}/index.html`)).text(), text);

    const sw = await fetch(`${base}/sw?b=${build}`);
    assert.equal(sw.headers.get('cache-control'), 'no-store');
    assert.match(sw.headers.get('content-type'), /javascript/);
    const swText = await sw.text();
    assert.ok(swText.includes(`'${build}'`));
    assert.ok(swText.includes(`"/v/${build}/css/a.css"`) && swText.includes(`"/v/${build}/js/a.js"`));
    assert.ok(!swText.includes('README'));
    assert.equal((await fetch(`${base}/sw.js`)).status, 200);

    const mf = await fetch(`${base}/manifest.webmanifest`);
    assert.match(mf.headers.get('content-type'), /manifest\+json/);
    assert.equal(JSON.parse(await mf.text()).icons[0].src, `/v/${build}/i.png`);

    const asset = await fetch(`${base}/v/${build}/js/a.js`);
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('content-type'), /javascript/);
    assert.match(asset.headers.get('cache-control'), /immutable/);
    assert.equal(await asset.text(), PUB['js/a.js']);

    // an outdated build id still resolves (old pages keep working) but is never cached
    const old = await fetch(`${base}/v/0000000000/js/a.js`);
    assert.equal(old.status, 200);
    assert.equal(old.headers.get('cache-control'), 'no-store');
    assert.equal((await fetch(`${base}/v/${build}/nope.js`)).status, 404);
    assert.ok([403, 404].includes((await fetch(`${base}/v/${build}/..%2F..%2Fserver.js`)).status));

    // a deploy changes the id used everywhere
    await fs.writeFile(path.join(dir, 'js/a.js'), 'export const a = 3;');
    await new Promise((r) => setTimeout(r, 15));
    const html2 = await (await fetch(`${base}/`)).text();
    assert.ok(!html2.includes(`/v/${build}/`));
  } finally {
    await new Promise((r) => app.close(r));
    await fs.rm(dir, { recursive: true, force: true });
  }
});
