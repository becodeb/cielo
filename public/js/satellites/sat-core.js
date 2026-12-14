// Satellite math: SGP4 (satellite.js) plus visibility (Earth shadow, twilight),
// brightness estimate and pass prediction. Pure functions: runs in Node tests,
// the page and the pass-finder Web Worker.
import * as satellite from '../../vendor/satellite.js/satellite.es.js';
import { Astronomy } from '../astro.js';

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const EARTH_RADIUS_KM = 6378.137;
const SUN_ANGULAR_RADIUS = 0.2666 * DEG;
/** Sun altitude below which a satellite can be seen with the naked eye (end of civil twilight). */
export const DARK_SUN_ALT = -6;
/** Estimated magnitudes fainter than this count as "not visible". */
export const FAINT_LIMIT = 5.5;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);

// ------------------------------------------------------------------ catalog

// Standard magnitude: brightness at 1000 km range and 50% illuminated (McCants-style).
const STD_MAG = [
  [/^ISS \(ZARYA\)/, -1.8],
  [/^CSS \(TIANHE\)/, -1.0],
  [/^HST$/, 2.0],
];

export function stdMagFor(name) {
  for (const [re, m] of STD_MAG) if (re.test(name)) return m;
  if (/ R\/B$/.test(name)) return 4.5;
  return 4.0;
}

export function satKind(name) {
  if (/^ISS \(/.test(name)) return 'iss';
  if (/^CSS \(/.test(name)) return 'css';
  if (name === 'HST') return 'hst';
  if (/ R\/B$/.test(name)) return 'rocket';
  return 'other';
}

/** Spanish friendly name for the best known objects; others keep the catalog name. */
export function friendlyName(name) {
  switch (satKind(name)) {
    case 'iss': return 'Estación Espacial Internacional (ISS)';
    case 'css': return 'Estación espacial china (Tiangong)';
    case 'hst': return 'Telescopio espacial Hubble';
    case 'rocket': return `${name.replace(/ R\/B$/, '')} (etapa de cohete)`;
    default: return name;
  }
}

export const noradId = (line1) => String(parseInt(line1.slice(2, 7), 10));

/** Build the satellite list from CelesTrak TLEs; drops duplicate station modules. */
export function prepareSats(tles) {
  const hasZarya = tles.some((t) => /^ISS \(ZARYA\)/.test(t.name));
  const hasTianhe = tles.some((t) => /^CSS \(TIANHE\)/.test(t.name));
  const out = [];
  for (const t of tles) {
    if (!t || !t.line1 || !t.line2) continue;
    if (hasZarya && /^ISS \(/.test(t.name) && !/^ISS \(ZARYA\)/.test(t.name)) continue; // docked modules
    if (hasTianhe && /^CSS \(/.test(t.name) && !/^CSS \(TIANHE\)/.test(t.name)) continue;
    let satrec;
    try { satrec = satellite.twoline2satrec(t.line1, t.line2); } catch { continue; }
    if (!satrec || satrec.error) continue;
    out.push({
      id: noradId(t.line1),
      name: t.name,
      friendly: friendlyName(t.name),
      kind: satKind(t.name),
      stdMag: stdMagFor(t.name),
      satrec,
      epochMs: (satrec.jdsatepoch - 2440587.5) * 86400000,
    });
  }
  return out;
}

// ------------------------------------------------------------------ geometry

/** Observer on the ground: ECEF position (km) and local East/North/Up axes in ECEF. */
export function makeObserver(latDeg, lonDeg, heightKm = 0) {
  const lat = latDeg * DEG;
  const lon = lonDeg * DEG;
  const g = satellite.geodeticToEcf({ latitude: lat, longitude: lon, height: heightKm });
  const sl = Math.sin(lat);
  const cl = Math.cos(lat);
  const so = Math.sin(lon);
  const co = Math.cos(lon);
  return {
    latDeg, lonDeg, heightKm,
    ecf: [g.x, g.y, g.z],
    east: [-so, co, 0],
    north: [-sl * co, -sl * so, cl],
    up: [cl * co, cl * so, sl],
  };
}

/** Unit vector to the Sun in the satellite.js inertial frame (TEME, treated as equator of date). */
export function sunUnitEci(date) {
  const v = Astronomy.GeoVector('Sun', date, false); // J2000 equatorial, AU
  const r = Astronomy.RotateVector(Astronomy.Rotation_EQJ_EQD(date), v);
  const n = Math.hypot(r.x, r.y, r.z);
  return [r.x / n, r.y / n, r.z / n];
}

/** Cached, interpolated Sun direction: cheap to query every frame. */
export class SunTrack {
  constructor(stepMs = 600000) {
    this.step = stepMs;
    this.cache = new Map();
  }

  sample(k) {
    let v = this.cache.get(k);
    if (!v) {
      if (this.cache.size > 2500) this.cache.clear();
      v = sunUnitEci(new Date(k * this.step));
      this.cache.set(k, v);
    }
    return v;
  }

  at(ms) {
    const k = Math.floor(ms / this.step);
    const a = this.sample(k);
    const b = this.sample(k + 1);
    const f = (ms - k * this.step) / this.step;
    const v = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    const n = norm(v);
    return [v[0] / n, v[1] / n, v[2] / n];
  }
}

/** Per-instant shared values: sidereal angle, Sun direction, observer in ECI, observer's Sun altitude. */
export function makeCtx(ms, obs, sunTrack) {
  const jd = ms / 86400000 + 2440587.5;
  const gmst = satellite.gstime(jd);
  const c = Math.cos(gmst);
  const s = Math.sin(gmst);
  const sun = sunTrack.at(ms);
  const o = obs.ecf;
  const sunEcf = [c * sun[0] + s * sun[1], -s * sun[0] + c * sun[1], sun[2]];
  return {
    ms, jd, gmst, c, s, sun,
    obsEci: [c * o[0] - s * o[1], s * o[0] + c * o[1], o[2]],
    sunAlt: Math.asin(Math.max(-1, Math.min(1, dot(sunEcf, obs.up)))) * RAD,
  };
}

/**
 * Fraction of the Sun's disk visible from a satellite (1 = full sunlight, 0 = umbra).
 * Conical shadow, spherical Earth. `pos` is the TEME position (km), `sun` a unit vector.
 */
export function sunlitFraction(pos, sun) {
  const rs = Math.hypot(pos[0] ?? pos.x, pos[1] ?? pos.y, pos[2] ?? pos.z);
  const px = pos[0] ?? pos.x;
  const py = pos[1] ?? pos.y;
  const pz = pos[2] ?? pos.z;
  const a = Math.asin(Math.min(1, EARTH_RADIUS_KM / rs)); // Earth's angular radius from the satellite
  const b = SUN_ANGULAR_RADIUS;
  const c = Math.acos(Math.max(-1, Math.min(1, -(px * sun[0] + py * sun[1] + pz * sun[2]) / rs))); // Earth-Sun separation
  if (c >= a + b) return 1;
  if (c <= a - b) return 0;
  return (c - (a - b)) / (2 * b);
}

/**
 * Apparent magnitude of a diffuse sphere: stdMag is the brightness at 1000 km and a 90 degree
 * phase angle; `phase` is the Sun-satellite-observer angle in radians (0 = full, PI = new).
 */
export function satMagnitude(stdMag, rangeKm, phase) {
  const f = Math.sin(phase) + (Math.PI - phase) * Math.cos(phase);
  return stdMag + 5 * Math.log10(rangeKm / 1000) - 2.5 * Math.log10(Math.max(f, 1e-3));
}

/**
 * State of one satellite for an observer at a given context.
 * Returns null when SGP4 fails (decayed or bad elements).
 */
export function satAt(sat, obs, ctx) {
  const r = satellite.sgp4(sat.satrec, (ctx.jd - sat.satrec.jdsatepoch) * 1440);
  if (!r || !r.position) return null;
  const p = r.position;
  const ex = ctx.c * p.x + ctx.s * p.y - obs.ecf[0];
  const ey = -ctx.s * p.x + ctx.c * p.y - obs.ecf[1];
  const ez = p.z - obs.ecf[2];
  const rho = Math.hypot(ex, ey, ez);
  const up = ex * obs.up[0] + ey * obs.up[1] + ez * obs.up[2];
  const e = ex * obs.east[0] + ey * obs.east[1] + ez * obs.east[2];
  const n = ex * obs.north[0] + ey * obs.north[1] + ez * obs.north[2];
  const alt = Math.asin(Math.max(-1, Math.min(1, up / rho))) * RAD;
  const az = ((Math.atan2(e, n) * RAD) % 360 + 360) % 360;
  const lit = sunlitFraction(p, ctx.sun);
  const sunlit = lit >= 0.5;
  // Phase angle: Sun - satellite - observer
  const rx = ctx.obsEci[0] - p.x;
  const ry = ctx.obsEci[1] - p.y;
  const rz = ctx.obsEci[2] - p.z;
  const cosPhase = (ctx.sun[0] * rx + ctx.sun[1] * ry + ctx.sun[2] * rz) / Math.hypot(rx, ry, rz);
  const phase = Math.acos(Math.max(-1, Math.min(1, cosPhase)));
  const mag = sunlit ? satMagnitude(sat.stdMag, rho, phase) : null;
  const dark = ctx.sunAlt < DARK_SUN_ALT;
  let reason = null;
  if (alt < 0) reason = 'below';
  else if (!dark) reason = 'daylight';
  else if (!sunlit) reason = 'shadow';
  else if (mag > FAINT_LIMIT) reason = 'faint';
  return {
    alt, az, range: rho, lit, sunlit, phase, mag, sunAlt: ctx.sunAlt,
    visible: reason === null,
    reason,
    pos: p, vel: r.velocity,
  };
}

/** Height above the ellipsoid (km) and speed (km/s) for a state from satAt. */
export function heightSpeed(st, ctx) {
  const g = satellite.eciToGeodetic(st.pos, ctx.gmst);
  return { height: g.height, speed: Math.hypot(st.vel.x, st.vel.y, st.vel.z) };
}

/** Reference implementation for tests: satellite.js own look angles. */
export function referenceLook(sat, latDeg, lonDeg, ms) {
  const d = new Date(ms);
  const gmst = satellite.gstime(ms / 86400000 + 2440587.5);
  const p = satellite.propagate(sat.satrec, d).position;
  const look = satellite.ecfToLookAngles(
    { latitude: latDeg * DEG, longitude: lonDeg * DEG, height: 0 },
    satellite.eciToEcf(p, gmst),
  );
  return { alt: look.elevation * RAD, az: look.azimuth * RAD, range: look.rangeSat };
}

// ------------------------------------------------------------------ pass prediction

const bisect = (f, lo, hi, tol = 500) => {
  // f(lo) and f(hi) have opposite signs; returns the crossing time (ms)
  let flo = f(lo);
  while (hi - lo > tol) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if ((fm > 0) === (flo > 0)) { lo = mid; flo = fm; } else hi = mid;
  }
  return (lo + hi) / 2;
};

/**
 * Passes of one satellite above `minMaxEl` degrees that have a visible part
 * (above the horizon, sunlit, Sun below -6 degrees, magnitude <= FAINT_LIMIT).
 * `grid` is {steps: [ms...], dark: [bool...], stepMs} shared between satellites.
 */
export function findPassesForSat(sat, obs, sunTrack, grid, { minMaxEl = 10 } = {}) {
  const passes = [];
  const altOf = (ms) => {
    const st = satAt(sat, obs, makeCtx(ms, obs, sunTrack));
    return st ? st.alt : -90;
  };
  const { steps, dark, stepMs } = grid;
  let prevAbove = false;
  let runStart = -1;
  const closeRun = (firstAbove, lastAbove) => {
    // expand to the true rise and set (the run may have started at dusk or ended at the window edge)
    let t0 = steps[firstAbove];
    let guard = 0;
    while (altOf(t0 - 15000) > 0 && guard++ < 150) t0 -= 15000;
    const rise = bisect(altOf, t0 - 15000, t0);
    let t1 = steps[lastAbove];
    guard = 0;
    while (altOf(t1 + 15000) > 0 && guard++ < 150) t1 += 15000;
    const set = bisect(altOf, t1, t1 + 15000);
    const pass = evaluatePass(sat, obs, sunTrack, rise, set, minMaxEl);
    if (pass) passes.push(pass);
  };
  for (let i = 0; i < steps.length; i++) {
    if (!dark[i] && !prevAbove) continue;
    const above = altOf(steps[i]) > 0;
    if (above && !prevAbove) runStart = i;
    if (!above && prevAbove) {
      closeRun(runStart, i - 1);
      runStart = -1;
    }
    prevAbove = above;
  }
  if (prevAbove && runStart >= 0) closeRun(runStart, steps.length - 1);
  void stepMs;
  return passes;
}

function evaluatePass(sat, obs, sunTrack, rise, set, minMaxEl) {
  const dt = 5000;
  const samples = [];
  for (let t = rise; t <= set + 1; t += dt) {
    const st = satAt(sat, obs, makeCtx(t, obs, sunTrack));
    if (st) samples.push({ t, st });
  }
  if (samples.length < 3) return null;
  let imax = 0;
  for (let i = 1; i < samples.length; i++) if (samples[i].st.alt > samples[imax].st.alt) imax = i;
  // refine the culmination to 1 s
  let best = samples[imax];
  for (let t = best.t - dt; t <= best.t + dt; t += 1000) {
    const st = satAt(sat, obs, makeCtx(t, obs, sunTrack));
    if (st && st.alt > best.st.alt) best = { t, st };
  }
  if (best.st.alt < minMaxEl) return null;
  // visible samples and the contiguous segment around the brightest one
  let ibright = -1;
  samples.forEach((s, i) => {
    if (s.st.visible && (ibright < 0 || s.st.mag < samples[ibright].st.mag)) ibright = i;
  });
  if (ibright < 0) return null;
  let a = ibright;
  let b = ibright;
  while (a > 0 && samples[a - 1].st.visible) a--;
  while (b < samples.length - 1 && samples[b + 1].st.visible) b++;
  let maxVis = samples[a];
  for (let i = a; i <= b; i++) if (samples[i].st.alt > maxVis.st.alt) maxVis = samples[i];
  const first = samples[0];
  const last = samples[samples.length - 1];
  const vs = samples[a];
  const ve = samples[b];
  const round1 = (x) => Math.round(x * 10) / 10;
  return {
    id: sat.id,
    name: sat.name,
    friendly: sat.friendly,
    kind: sat.kind,
    start: rise,
    end: set,
    maxT: best.t,
    startAz: round1(first.st.az),
    endAz: round1(last.st.az),
    maxAz: round1(best.st.az),
    maxEl: round1(best.st.alt),
    visStart: vs.t,
    visEnd: ve.t,
    visStartAz: round1(vs.st.az),
    visStartAlt: round1(vs.st.alt),
    visEndAz: round1(ve.st.az),
    visEndAlt: round1(ve.st.alt),
    maxVisAlt: round1(maxVis.st.alt),
    maxVisT: maxVis.t,
    peakMag: round1(samples[ibright].st.mag),
    peakMagT: samples[ibright].t,
    // why the visible part is shorter than the pass
    startsInShadow: vs.t > rise + 10000 && !first.st.sunlit,
    entersShadow: ve.t < set - 10000 && !last.st.sunlit,
    inDaylightAtStart: vs.t > rise + 10000 && first.st.sunAlt >= DARK_SUN_ALT,
  };
}

/** Time grid for pass search; `dark` flags the steps where the sky is dark enough (Sun below -5). */
export function makeGrid(startMs, days, obs, sunTrack, stepMs = 40000) {
  const steps = [];
  const dark = [];
  const n = Math.ceil((days * 86400000) / stepMs);
  for (let i = 0; i < n; i++) {
    const t = startMs + i * stepMs;
    steps.push(t);
    dark.push(makeCtx(t, obs, sunTrack).sunAlt < DARK_SUN_ALT + 1);
  }
  return { steps, dark, stepMs };
}

/** Synchronous convenience: all visible passes for a list of prepared sats, sorted by start time. */
export function findPasses(sats, { lat, lon, startMs, days = 3, minMaxEl = 10 }) {
  const obs = makeObserver(lat, lon);
  const sunTrack = new SunTrack();
  const grid = makeGrid(startMs, days, obs, sunTrack);
  const all = [];
  for (const s of sats) all.push(...findPassesForSat(s, obs, sunTrack, grid, { minMaxEl }));
  return all.sort((x, y) => x.start - y.start);
}
