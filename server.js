// Cielo server: static files, /health and a cached CelesTrak TLE proxy.
// Zero dependencies (Node 22+).
import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const TLE_SOURCES = [
  'https://celestrak.org/NORAD/elements/gp.php?GROUP=visual&FORMAT=tle',
  'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=tle',
];
export const TLE_TTL_MS = 6 * 60 * 60 * 1000; // refresh at most every 6 h
export const TLE_RETRY_MS = 15 * 60 * 1000; // after a failure, wait before trying again

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

/** Parse 3-line TLE text into [{name, line1, line2}] (tolerates blank lines and CRLF). */
export function parseTle(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.length);
  const out = [];
  for (let i = 0; i + 2 < lines.length; ) {
    if (lines[i + 1].startsWith('1 ') && lines[i + 2].startsWith('2 ')) {
      out.push({ name: lines[i].trim(), line1: lines[i + 1], line2: lines[i + 2] });
      i += 3;
    } else {
      i += 1; // resync on garbage
    }
  }
  return out;
}

const noradId = (sat) => sat.line1.slice(2, 7).trim();

/** Merge lists, de-duplicating by NORAD catalog number (first occurrence wins). */
export function mergeTle(lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const sat of list) {
      const id = noradId(sat);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(sat);
    }
  }
  return out;
}

async function defaultFetcher(url) {
  const res = await fetch(url, {
    headers: { 'user-agent': 'cielo-app/1.0 (educational sky app)' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.text();
}

/**
 * Cached TLE service. One in-flight fetch at most; stale data served on failure.
 * `fetcher(url) -> Promise<string>` is injectable for tests.
 */
export function createTleService({
  fetcher = defaultFetcher,
  dataDir = path.join(HERE, 'data'),
  ttlMs = TLE_TTL_MS,
  retryMs = TLE_RETRY_MS,
  now = () => Date.now(),
  sources = TLE_SOURCES,
} = {}) {
  const file = path.join(dataDir, 'tle.json');
  let cache = null; // { fetchedAt, sats }
  let inflight = null;
  let lastFailure = 0;
  let diskLoaded = false;

  async function loadDisk() {
    if (diskLoaded) return;
    diskLoaded = true;
    try {
      const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
      if (Array.isArray(parsed.sats) && typeof parsed.fetchedAt === 'number') cache = parsed;
    } catch {
      /* no usable disk cache */
    }
  }

  async function refresh() {
    const texts = await Promise.all(sources.map((u) => fetcher(u)));
    const sats = mergeTle(texts.map(parseTle));
    if (!sats.length) throw new Error('CelesTrak returned no satellites');
    const fresh = { fetchedAt: now(), sats };
    cache = fresh;
    try {
      await fs.mkdir(dataDir, { recursive: true });
      const tmp = `${file}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(fresh));
      await fs.rename(tmp, file);
    } catch (err) {
      console.error('tle cache write failed:', err.message);
    }
    return fresh;
  }

  /** Resolves {sats, fetchedAt, stale} or throws if nothing is available. */
  async function get() {
    await loadDisk();
    const age = cache ? now() - cache.fetchedAt : Infinity;
    if (cache && age < ttlMs) return { ...cache, stale: false };
    const backingOff = lastFailure && now() - lastFailure < retryMs;
    if (!backingOff) {
      if (!inflight) {
        inflight = refresh()
          .catch((err) => {
            lastFailure = now();
            console.error('tle refresh failed:', err.message);
            return null;
          })
          .finally(() => {
            inflight = null;
          });
      }
      const fresh = await inflight;
      if (fresh) return { ...fresh, stale: false };
    }
    if (cache) return { ...cache, stale: true };
    throw new Error('no TLE data available');
  }

  return { get };
}

function cacheControl(rel, ext) {
  if (ext === '.html' || rel === 'sw.js' || ext === '.webmanifest') return 'no-cache';
  if (rel.startsWith('vendor/')) return 'public, max-age=604800';
  return 'no-cache'; // revalidate via ETag; cheap and always fresh
}

async function serveStatic(publicDir, req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400).end('bad request');
    return;
  }
  if (pathname.includes('\0')) {
    res.writeHead(400).end('bad request');
    return;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const full = path.join(publicDir, path.normalize(pathname));
  if (full !== publicDir && !full.startsWith(publicDir + path.sep)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  let st;
  try {
    st = await fs.stat(full);
    if (st.isDirectory()) throw new Error('dir');
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
    return;
  }
  const ext = path.extname(full).toLowerCase();
  const rel = path.relative(publicDir, full).split(path.sep).join('/');
  const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
  const headers = {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': cacheControl(rel, ext),
    etag,
    'x-content-type-options': 'nosniff',
  };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers).end();
    return;
  }
  headers['content-length'] = st.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(full).pipe(res);
}

export function createApp({
  publicDir = path.join(HERE, 'public'),
  tle = createTleService(),
} = {}) {
  const root = path.resolve(publicDir);
  return http.createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, 'http://x');
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD' }).end('method not allowed');
        return;
      }
      if (pathname === '/health') {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
        res.end(req.method === 'HEAD' ? undefined : 'ok');
        return;
      }
      if (pathname === '/api/tle') {
        try {
          const { sats, fetchedAt, stale } = await tle.get();
          res.writeHead(200, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'public, max-age=900',
            'x-tle-fetched-at': new Date(fetchedAt).toISOString(),
            'x-tle-stale': stale ? '1' : '0',
          });
          res.end(req.method === 'HEAD' ? undefined : JSON.stringify(sats));
        } catch {
          res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'retry-after': '600' });
          res.end(JSON.stringify({ error: 'tle_unavailable' }));
        }
        return;
      }
      await serveStatic(root, req, res);
    } catch (err) {
      console.error('request failed:', err);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('internal error');
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const dataDir = path.resolve(process.env.DATA_DIR || path.join(HERE, 'data'));
  const server = createApp({ tle: createTleService({ dataDir }) });
  server.listen(port, '0.0.0.0', () => console.log(`cielo listening on :${port} (data: ${dataDir})`));
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
