// Stereographic projection centred on a view direction. Pure math, no DOM.
// World frame is ENU: x = East, y = North, z = Up. Azimuth is measured from
// North through East. The view looks along `f`; `r` is screen-right, `u`
// screen-up, all unit vectors in ENU.
import { DEG } from './astro.js';

/** Basis for a view direction (deg) plus roll (rad, positive tilts the screen's up towards the right). */
export function makeBasis(azDeg, altDeg, rollRad = 0) {
  const az = azDeg * DEG;
  const alt = altDeg * DEG;
  const f = [Math.sin(az) * Math.cos(alt), Math.cos(az) * Math.cos(alt), Math.sin(alt)];
  const r0 = [Math.cos(az), -Math.sin(az), 0];
  // u0 = r0 x f
  const u0 = [
    r0[1] * f[2] - r0[2] * f[1],
    r0[2] * f[0] - r0[0] * f[2],
    r0[0] * f[1] - r0[1] * f[0],
  ];
  const c = Math.cos(rollRad);
  const s = Math.sin(rollRad);
  const u = [u0[0] * c + r0[0] * s, u0[1] * c + r0[1] * s, u0[2] * c + r0[2] * s];
  const r = [r0[0] * c - u0[0] * s, r0[1] * c - u0[1] * s, r0[2] * c - u0[2] * s];
  return { f, r, u };
}

/** Pixels per unit of stereographic plane so that `fovDeg` spans the larger screen side. */
export function viewScale(fovDeg, width, height) {
  return Math.max(width, height) / 2 / (2 * Math.tan((fovDeg * DEG) / 4));
}

export const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Project an ENU unit vector. Writes screen x,y into out and returns d, the
 * cosine of the angle from the view centre (d < 0 means behind the viewer).
 * `dClamp` limits how far behind points are pushed (avoids infinities).
 */
export function projectVec(basis, k, cx, cy, e, n, u, out, dClamp = -0.9) {
  const { f, r, u: up } = basis;
  let d = e * f[0] + n * f[1] + u * f[2];
  const x = e * r[0] + n * r[1] + u * r[2];
  const y = e * up[0] + n * up[1] + u * up[2];
  const dd = d < dClamp ? dClamp : d;
  const s = (2 * k) / (1 + dd);
  out[0] = cx + x * s;
  out[1] = cy - y * s;
  return d;
}

/** Inverse: screen pixel -> ENU unit vector. */
export function unprojectPoint(basis, k, cx, cy, x, y) {
  const px = (x - cx) / k;
  const py = -(y - cy) / k;
  const q = px * px + py * py;
  const d = (4 - q) / (4 + q);
  const sx = (4 * px) / (4 + q);
  const sy = (4 * py) / (4 + q);
  const { f, r, u } = basis;
  return [0, 1, 2].map((i) => sx * r[i] + sy * u[i] + d * f[i]);
}

/**
 * Image on screen of the small/great circle {v : n.v = c} (n a unit ENU vector).
 * Returns {type:'circle', x, y, r}, {type:'line', x, y, dx, dy} (a line through
 * (x,y) with direction (dx,dy)), or null when the circle is empty/invisible.
 */
export function planeOnScreen(basis, k, cx, cy, n, c) {
  const nx = dot3(n, basis.r);
  const ny = dot3(n, basis.u);
  const nd = dot3(n, basis.f);
  const den = nd + c;
  if (Math.abs(den) < 1e-4) {
    // q term vanishes: nx*px + ny*py = c - nd  (a straight line)
    const len = Math.hypot(nx, ny);
    if (len < 1e-9) return null;
    const off = (c - nd) / len;
    const px = (nx / len) * off;
    const py = (ny / len) * off;
    return { type: 'line', x: cx + px * k, y: cy - py * k, dx: ny / len, dy: nx / len };
  }
  const Cx = (2 * nx) / den;
  const Cy = (2 * ny) / den;
  const R2 = Cx * Cx + Cy * Cy + (4 * (nd - c)) / den;
  if (R2 <= 0) return null;
  const R = Math.sqrt(R2);
  if (R * k > 2e5) {
    // effectively a line: use the tangent at the point nearest the centre
    const len = Math.hypot(Cx, Cy) || 1;
    const px = Cx - (Cx / len) * R;
    const py = Cy - (Cy / len) * R;
    return { type: 'line', x: cx + px * k, y: cy - py * k, dx: Cy / len, dy: Cx / len };
  }
  return { type: 'circle', x: cx + Cx * k, y: cy - Cy * k, r: R * k };
}

/** True when ENU vector v lies inside the screen-space image of a circle from planeOnScreen where n.v < c. */
export function belowPlane(basis, n, c, v) {
  return dot3(n, v) < c;
}
