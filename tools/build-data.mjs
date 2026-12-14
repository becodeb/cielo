// Converts d3-celestial data (BSD-3, Olaf Frohn) into compact files for the app.
//
//   node tools/build-data.mjs [srcDir] [outDir]
//
// srcDir defaults to $CELESTIAL_SRC or ~/.cache/cielo-dl and must hold:
//   stars.6.json starnames.json constellations.json constellations.lines.json mw.json LICENSE
// (download from https://github.com/ofrohn/d3-celestial/tree/master/data).
// Output is deterministic, so a second run produces no diff.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (dir, f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));

const round = (v, d) => {
  const k = 10 ** d;
  return Math.round(v * k) / k;
};
/** Source strings contain exotic spaces (U+2005 etc.) and directional marks. */
const clean = (t) => String(t ?? '').replace(/[\u200e\u200f]/g, '').replace(/[\s\u2000-\u200a\u00a0]+/g, ' ').trim();
/** d3-celestial stores RA as longitude in [-180, 180]; app uses [0, 360). */
const ra360 = (lon) => (lon < 0 ? lon + 360 : lon);

/** Spanish names for bright stars whose d3-celestial entry has no `es` field. */
const SPANISH_NAMES = { 30438: 'Canopo' };

export function convertStars(starsGeo, namesRaw) {
  const stars = starsGeo.features.map((f) => {
    const [lon, lat] = f.geometry.coordinates;
    const bv = parseFloat(f.properties.bv);
    return [
      round(ra360(lon), 3),
      round(lat, 3),
      round(f.properties.mag, 2),
      Number.isFinite(bv) ? round(bv, 2) : null,
      f.id,
    ];
  });
  stars.sort((a, b) => a[2] - b[2] || a[4] - b[4]);

  const present = new Set(stars.map((s) => s[4]));
  const names = {};
  for (const hip of Object.keys(namesRaw).map(Number).sort((a, b) => a - b)) {
    if (!present.has(hip)) continue;
    const n = namesRaw[hip];
    const name = SPANISH_NAMES[hip] || clean(n.es || n.name);
    const bayer = n.bayer || '';
    if (!name && !bayer) continue;
    // [display name (Spanish when known), Bayer letter, constellation code]
    names[hip] = [name, bayer, n.c || ''];
  }
  return { stars, names };
}

/** The source lists `Crux` as its own genitive. */
const GENITIVE_FIXES = { Cru: 'Crucis' };

export function convertConstellations(consGeo, linesGeo) {
  const lineById = new Map(linesGeo.features.map((f) => [f.id, f.geometry.coordinates]));
  const info = [];
  const lines = {};
  for (const f of consGeo.features) {
    const p = f.properties;
    const [lon, lat] = f.geometry.coordinates;
    info.push({
      id: f.id,
      es: clean(p.es || p.name),
      la: clean(p.la || p.name),
      gen: GENITIVE_FIXES[f.id] || clean(p.gen || p.name),
      ra: round(ra360(lon), 2),
      dec: round(lat, 2),
    });
    const segs = lineById.get(f.id);
    if (segs) {
      lines[f.id] = segs.map((seg) => seg.map(([x, y]) => [round(ra360(x), 3), round(y, 3)]));
    }
  }
  info.sort((a, b) => a.id.localeCompare(b.id));
  return { info, lines };
}

/** Douglas-Peucker on a ring or polyline (tolerance in degrees). */
function simplifyRing(ring, tol) {
  if (ring.length < 5) return ring;
  // A closed ring has identical endpoints: split at the farthest point first.
  const [x0, y0] = ring[0];
  const [xn, yn] = ring[ring.length - 1];
  if (x0 === xn && y0 === yn) {
    let far = 1;
    let best = -1;
    for (let i = 1; i < ring.length - 1; i++) {
      const d = Math.hypot(ring[i][0] - x0, ring[i][1] - y0);
      if (d > best) {
        best = d;
        far = i;
      }
    }
    const a = simplifyRing(ring.slice(0, far + 1), tol);
    const b = simplifyRing(ring.slice(far), tol);
    return a.concat(b.slice(1));
  }
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[ring.length - 1] = 1;
  const stack = [[0, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0;
    let idx = -1;
    const [ax, ay] = ring[a];
    const [bx, by] = ring[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * (ring[i][0] - ax) - dx * (ring[i][1] - ay)) / len;
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > tol && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return ring.filter((_, i) => keep[i]);
}

/** Milky Way: brightness levels (ol1 faintest outline ... ol5 brightest core), each a list of flat rings. */
export function convertMilkyWay(mwGeo, tol = 0.6) {
  const levels = [];
  for (const f of mwGeo.features) {
    const rings = [];
    for (const polygon of f.geometry.coordinates) {
      for (const ring of polygon) {
        // Unwrap RA so the ring is continuous before simplifying, then re-wrap.
        const flat = simplifyRing(ring, tol);
        if (flat.length < 4) continue;
        const out = [];
        for (const [x, y] of flat) out.push(round(ra360(x), 1), round(y, 1));
        rings.push(out);
      }
    }
    levels.push(rings);
  }
  return levels;
}

const compactJson = (v) => JSON.stringify(v) + '\n';

export function buildData(srcDir, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const { stars, names } = convertStars(read(srcDir, 'stars.6.json'), read(srcDir, 'starnames.json'));
  const { info, lines } = convertConstellations(
    read(srcDir, 'constellations.json'),
    read(srcDir, 'constellations.lines.json'),
  );
  const mw = convertMilkyWay(read(srcDir, 'mw.json'));
  const files = {
    'stars.json': stars,
    'names.json': names,
    'constellations.json': info,
    'constellation-lines.json': lines,
    'milkyway.json': mw,
  };
  const sizes = {};
  for (const [name, value] of Object.entries(files)) {
    const text = compactJson(value);
    fs.writeFileSync(path.join(outDir, name), text);
    sizes[name] = text.length;
  }
  const lic = path.join(srcDir, 'LICENSE');
  if (fs.existsSync(lic)) fs.copyFileSync(lic, path.join(outDir, 'LICENSE-d3-celestial.txt'));
  return { sizes, counts: { stars: stars.length, names: Object.keys(names).length, constellations: info.length } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const src = process.argv[2] || process.env.CELESTIAL_SRC || path.join(os.homedir(), '.cache', 'cielo-dl');
  const out = process.argv[3] || path.join(HERE, '..', 'public', 'data');
  const { sizes, counts } = buildData(path.resolve(src), path.resolve(out));
  console.log('counts', counts);
  for (const [n, s] of Object.entries(sizes)) console.log(`${n}: ${(s / 1024).toFixed(1)} KB`);
}
