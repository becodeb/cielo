// Cielo server: static files, /health and a cached CelesTrak TLE proxy.
// Zero dependencies (Node 22+).
import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream, readdirSync, statSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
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

// ---------------------------------------------------------------- build version
// The build id is a hash of everything under public/. Assets are served under
// /v/<build>/... (immutable) and index.html/sw/manifest are templated with it, so a
// CDN that caches .js/.css aggressively can never serve a stale module graph.
const TEMPLATED = new Set(['index.html', 'sw.js', 'manifest.webmanifest']);
const NOT_PRECACHED = /\.(md|txt)$/i;

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

/** Hash of the relative paths and bytes of every file in publicDir (10 hex chars). */
export function computeBuild(publicDir) {
  const h = createHash('sha256');
  for (const rel of listFiles(publicDir)) {
    h.update(rel);
    h.update('\0');
    h.update(readFileSync(path.join(publicDir, rel)));
    h.update('\0');
  }
  return h.digest('hex').slice(0, 10);
}

/** Cached build info; re-hashes only when a file's size or mtime changes (cheap stat walk). */
export function createBuildInfo(publicDir) {
  let sig = '';
  let info = null;
  return {
    get() {
      const files = listFiles(publicDir);
      const nextSig = files.map((rel) => {
        const st = statSync(path.join(publicDir, rel));
        return `${rel}:${st.size}:${Math.floor(st.mtimeMs)}`;
      }).join('|');
      if (!info || nextSig !== sig) {
        sig = nextSig;
        info = {
          build: computeBuild(publicDir),
          precache: files.filter((rel) => !TEMPLATED.has(rel) && !NOT_PRECACHED.test(rel)),
        };
      }
      return info;
    },
  };
}

/** Fill the __BUILD__ / "__PRECACHE__" placeholders of a templated public file. */
export function applyTemplate(text, { build, precache }) {
  const list = precache.map((rel) => `/v/${build}/${rel}`);
  return text.replaceAll('"__PRECACHE__"', JSON.stringify(list)).replaceAll('__BUILD__', build);
}

function cacheControl(rel, ext, versioned, stale) {
  if (stale) return 'no-store';
  if (versioned) return 'public, max-age=31536000, immutable';
  if (ext === '.html' || rel === 'sw.js' || ext === '.webmanifest') return 'no-cache';
  if (rel.startsWith('vendor/')) return 'public, max-age=604800';
  return 'no-cache'; // revalidate via ETag; cheap and always fresh
}

/** Resolve a request pathname to a file inside publicDir; returns {rel, full, st} or an HTTP status. */
async function resolveFile(publicDir, pathname) {
  if (pathname.includes('\0')) return { status: 400 };
  if (pathname.endsWith('/')) pathname += 'index.html';
  const full = path.join(publicDir, path.normalize(pathname));
  if (full !== publicDir && !full.startsWith(publicDir + path.sep)) return { status: 403 };
  try {
    const st = await fs.stat(full);
    if (st.isDirectory()) throw new Error('dir');
    return { full, st, rel: path.relative(publicDir, full).split(path.sep).join('/') };
  } catch {
    return { status: 404 };
  }
}

async function serveTemplated(publicDir, rel, buildInfo, req, res) {
  const r = await resolveFile(publicDir, `/${rel}`);
  if (r.status) { res.writeHead(r.status).end('not found'); return; }
  const info = buildInfo.get();
  const body = applyTemplate(await fs.readFile(r.full, 'utf8'), info);
  const ext = path.extname(rel);
  const etag = `"${info.build}-${rel}"`; // the build hash covers every byte these files are made from
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { etag, 'cache-control': rel === 'sw.js' ? 'no-store' : 'no-cache' }).end();
    return;
  }
  res.writeHead(200, {
    etag,
    'content-type': MIME[ext] || 'text/plain; charset=utf-8',
    // The build id changes with every deploy, so neither a CDN nor the browser may reuse these.
    'cache-control': rel === 'sw.js' ? 'no-store' : 'no-cache',
    'x-cielo-build': info.build,
    'x-content-type-options': 'nosniff',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

async function serveStatic(publicDir, pathname, req, res, { versioned = false, stale = false, build = '' } = {}) {
  const r = await resolveFile(publicDir, pathname);
  if (r.status) {
    res.writeHead(r.status, { 'content-type': 'text/plain; charset=utf-8' }).end(r.status === 404 ? 'not found' : r.status === 403 ? 'forbidden' : 'bad request');
    return;
  }
  const { full, st, rel } = r;
  const ext = path.extname(full).toLowerCase();
  const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
  const headers = {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': cacheControl(rel, ext, versioned, stale),
    etag,
    'x-content-type-options': 'nosniff',
  };
  if (build) headers['x-cielo-build'] = build;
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
  const buildInfo = createBuildInfo(root);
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
      let pathname2;
      try {
        pathname2 = decodeURIComponent(pathname);
      } catch {
        res.writeHead(400).end('bad request');
        return;
      }
      if (pathname2 === '/' || pathname2 === '/index.html') return await serveTemplated(root, 'index.html', buildInfo, req, res);
      // The service worker lives at /sw (no .js extension: CDNs cache by extension) and /sw.js.
      if (pathname2 === '/sw' || pathname2 === '/sw.js') return await serveTemplated(root, 'sw.js', buildInfo, req, res);
      if (pathname2 === '/manifest.webmanifest') return await serveTemplated(root, 'manifest.webmanifest', buildInfo, req, res);
      const v = /^\/v\/([0-9a-f]{10})(\/.*)$/.exec(pathname2);
      if (v) {
        // An old build id still gets the current file, but never as immutable.
        const current = buildInfo.get().build;
        if (v[1] === current) return await serveStatic(root, v[2], req, res, { versioned: true, build: current });
        return await serveStatic(root, v[2], req, res, { stale: true, build: current });
      }
      await serveStatic(root, pathname2, req, res);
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
