// Geometry of a constellation figure from the catalog line data: segments, the stars at
// the line ends, and a good centre/extent for framing. Cached per code.
import { equatorialToHorizontal, DEG, RAD, normDeg } from '../astro.js';

const cache = new Map();

const toRaDec = (p, k) => ({ ra: normDeg(Math.atan2(p[k + 1], p[k]) * RAD), dec: Math.asin(Math.max(-1, Math.min(1, p[k + 2]))) * RAD });

export function figure(catalog, code) {
  if (cache.has(catalog) && cache.get(catalog).has(code)) return cache.get(catalog).get(code);
  const segs = [];
  const ends = [];
  for (const l of catalog.lines) {
    if (l.id !== code) continue;
    const seg = [];
    for (let k = 0; k < l.pts.length; k += 3) {
      const rd = toRaDec(l.pts, k);
      seg.push(rd);
      ends.push(rd);
    }
    segs.push(seg);
  }
  // stars at the line ends (within 0.25 deg)
  const found = new Map();
  for (const e of ends) {
    let best = -1;
    let bd = 0.25;
    for (let i = 0; i < catalog.count; i++) {
      const r = catalog.rows[i];
      const dd = Math.hypot((r[0] - e.ra + 540) % 360 - 180, r[1] - e.dec); // cheap, fine at these scales
      if (dd < bd * (1 / Math.max(0.2, Math.cos(e.dec * DEG)))) {
        const real = Math.hypot(((r[0] - e.ra + 540) % 360 - 180) * Math.cos(e.dec * DEG), r[1] - e.dec);
        if (real < bd) { bd = real; best = i; }
      }
    }
    if (best >= 0) found.set(best, { index: best, ra: catalog.rows[best][0], dec: catalog.rows[best][1], mag: catalog.mag[best] });
  }
  // centre = mean unit vector of the ends; extent = max angular distance to it
  let x = 0; let y = 0; let z = 0;
  for (const e of ends) {
    x += Math.cos(e.dec * DEG) * Math.cos(e.ra * DEG);
    y += Math.cos(e.dec * DEG) * Math.sin(e.ra * DEG);
    z += Math.sin(e.dec * DEG);
  }
  const n = Math.hypot(x, y, z) || 1;
  const center = { ra: normDeg(Math.atan2(y, x) * RAD), dec: Math.asin(z / n) * RAD };
  let extent = 5;
  for (const e of ends) {
    const dot = (Math.cos(e.dec * DEG) * Math.cos(e.ra * DEG) * x + Math.cos(e.dec * DEG) * Math.sin(e.ra * DEG) * y + Math.sin(e.dec * DEG) * z) / n;
    extent = Math.max(extent, Math.acos(Math.max(-1, Math.min(1, dot))) * RAD);
  }
  const fig = { code, segs, stars: [...found.values()].sort((a, b) => a.mag - b.mag), center, extent };
  if (!cache.has(catalog)) cache.set(catalog, new Map());
  cache.get(catalog).set(code, fig);
  return fig;
}

/** Current alt/az of the centre of a figure. */
export const figureHorizontal = (fig, date, lat, lon) => equatorialToHorizontal(fig.center.ra, fig.center.dec, date, lat, lon);
