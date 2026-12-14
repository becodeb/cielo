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
