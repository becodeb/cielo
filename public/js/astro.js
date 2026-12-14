// Astronomy math: time, coordinates, precession, refraction and thin wrappers
// around astronomy-engine for the Sun, Moon and planets.
// Pure functions (no DOM) so they can be unit tested in Node.
import * as Astronomy from '../vendor/astronomy-engine/astronomy.js';

export { Astronomy };
export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

export const normDeg = (d) => ((d % 360) + 360) % 360;
/** Signed shortest difference b - a in degrees, in (-180, 180]. */
export const angDiff = (a, b) => {
  const d = normDeg(b - a);
  return d > 180 ? d - 360 : d;
};

/** Julian date (UT) from a JS Date. */
export function julianDate(date) {
  return date.getTime() / 86400000 + 2440587.5;
}

/** Greenwich mean sidereal time in degrees [0, 360) (Meeus, eq. 12.4). */
export function gmstDeg(date) {
  const jd = julianDate(date);
  const T = (jd - 2451545.0) / 36525;
  const g =
    280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * T * T - (T * T * T) / 38710000;
  return normDeg(g);
}

/** Local mean sidereal time in degrees; east longitude positive. */
export const lstDeg = (date, lonDeg) => normDeg(gmstDeg(date) + lonDeg);

// ---- 3x3 matrices, row-major arrays of 9 ----
export const mul3 = (a, b) => {
  const r = new Array(9);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    }
  }
  return r;
};
export const apply3 = (m, v) => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const rotZ = (a) => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
};

/** Unit vector for equatorial coordinates in degrees. */
export function equatorialVector(raDeg, decDeg) {
  const ra = raDeg * DEG;
  const dec = decDeg * DEG;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
}

/** Precession matrix J2000 -> mean equator of date (Meeus 21.2, IAU 1976). */
export function precessionMatrix(date) {
  const T = (julianDate(date) - 2451545.0) / 36525;
  const AS = DEG / 3600;
  const zeta = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T * T * T) * AS;
  const z = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T * T * T) * AS;
  const th = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T * T * T) * AS;
  const c = Math.cos(th);
  const s = Math.sin(th);
  const ry = [c, 0, -s, 0, 1, 0, s, 0, c];
  return mul3(rotZ(z), mul3(ry, rotZ(zeta)));
}

/**
 * Matrix taking a J2000 equatorial unit vector to local horizontal axes
 * (x = East, y = North, z = Up). Includes precession (about 0.36 deg by 2026).
 */
export function j2000ToEnuMatrix(date, latDeg, lonDeg) {
  const P = precessionMatrix(date);
  // Rotate by -LST so x' points at the local meridian; y' then points East.
  const R = rotZ(-lstDeg(date, lonDeg) * DEG);
  const phi = latDeg * DEG;
  const sp = Math.sin(phi);
  const cp = Math.cos(phi);
  const toEnu = [
    0, 1, 0, // East = y'
    -sp, 0, cp, // North
    cp, 0, sp, // Up
  ];
  return mul3(toEnu, mul3(R, P));
}

/** (east, north, up) unit vector -> {alt, az} degrees, az from North through East. */
export function enuToAltAz(e, n, u) {
  const alt = Math.asin(Math.max(-1, Math.min(1, u))) * RAD;
  const az = normDeg(Math.atan2(e, n) * RAD);
  return { alt, az };
}

/** {alt, az} (degrees) -> (east, north, up) unit vector. */
export function altAzToEnu(altDeg, azDeg) {
  const alt = altDeg * DEG;
  const az = azDeg * DEG;
  return [Math.sin(az) * Math.cos(alt), Math.cos(az) * Math.cos(alt), Math.sin(alt)];
}

/**
 * Atmospheric refraction in degrees for a true (geometric) altitude in degrees
 * (Saemundsson). Fades to zero below -1 deg so objects don't jump at the horizon.
 */
export function refractionDeg(trueAltDeg) {
  if (trueAltDeg < -1) return 0;
  const h = Math.max(trueAltDeg, -0.99);
  const r = 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * DEG) / 60;
  return trueAltDeg < 0 ? r * (trueAltDeg + 1) : r;
}

/**
 * J2000 equatorial coordinates (degrees) -> horizontal.
 * Uses precession; nutation/aberration (< 0.01 deg) are ignored for stars.
 */
export function equatorialToHorizontal(raDeg, decDeg, date, latDeg, lonDeg, { refraction = false } = {}) {
  const m = j2000ToEnuMatrix(date, latDeg, lonDeg);
  const [e, n, u] = apply3(m, equatorialVector(raDeg, decDeg));
  const h = enuToAltAz(e, n, u);
  if (refraction) h.alt += refractionDeg(h.alt);
  return h;
}

// ---------------- Solar system ----------------

export const PLANETS = [
  { id: 'mercury', body: 'Mercury', name: 'Mercurio', color: '#cfc7bb' },
  { id: 'venus', body: 'Venus', name: 'Venus', color: '#fff4d2' },
  { id: 'mars', body: 'Mars', name: 'Marte', color: '#ff8f66' },
  { id: 'jupiter', body: 'Jupiter', name: 'Júpiter', color: '#ffe4b8' },
  { id: 'saturn', body: 'Saturn', name: 'Saturno', color: '#f1d68f' },
  { id: 'uranus', body: 'Uranus', name: 'Urano', color: '#a6e8ee' },
  { id: 'neptune', body: 'Neptune', name: 'Neptuno', color: '#86a6ff' },
];

const observerCache = new Map();
function observer(lat, lon) {
  const key = `${lat},${lon}`;
  let o = observerCache.get(key);
  if (!o) {
    if (observerCache.size > 20) observerCache.clear();
    o = new Astronomy.Observer(lat, lon, 0);
    observerCache.set(key, o);
  }
  return o;
}

/** Spanish Moon phase name from the Sun-Moon elongation (0 new, 180 full), degrees. */
export function moonPhaseName(phaseDeg) {
  const p = normDeg(phaseDeg);
  if (p < 22.5 || p >= 337.5) return 'Luna nueva';
  if (p < 67.5) return 'Luna creciente';
  if (p < 112.5) return 'Cuarto creciente';
  if (p < 157.5) return 'Gibosa creciente';
  if (p < 202.5) return 'Luna llena';
  if (p < 247.5) return 'Gibosa menguante';
  if (p < 292.5) return 'Cuarto menguante';
  return 'Luna menguante';
}

/**
 * Position and brightness of one body for an observer.
 * Returns {id, type, name, alt, az, ra, dec (J2000 degrees), mag, distAu}.
 * `refraction: true` lifts alt by atmospheric refraction.
 */
export function bodyInfo(body, date, lat, lon, { refraction = false } = {}) {
  const obs = observer(lat, lon);
  const eqDate = Astronomy.Equator(body, date, obs, true, true);
  const hor = Astronomy.Horizon(date, obs, eqDate.ra, eqDate.dec, null);
  const eqJ = Astronomy.Equator(body, date, obs, false, true);
  const mag = Astronomy.Illumination(body, date).mag;
  let alt = hor.altitude;
  if (refraction) alt += refractionDeg(alt);
  return { alt, az: hor.azimuth, ra: eqJ.ra * 15, dec: eqJ.dec, mag, distAu: eqDate.dist };
}

export function sunInfo(date, lat, lon, opts) {
  const b = bodyInfo('Sun', date, lat, lon, opts);
  return { ...b, id: 'sun', type: 'sun', name: 'Sol', mag: -26.7 };
}

export function moonInfo(date, lat, lon, opts) {
  const b = bodyInfo('Moon', date, lat, lon, opts);
  const ill = Astronomy.Illumination('Moon', date);
  const elong = Astronomy.MoonPhase(date); // 0 new, 90 first quarter, 180 full, 270 last quarter
  return {
    ...b,
    id: 'moon',
    type: 'moon',
    name: 'Luna',
    mag: ill.mag,
    phaseAngle: ill.phase_angle, // Sun-Moon-Earth angle: 0 full, 180 new
    fraction: ill.phase_fraction,
    elongation: elong,
    waxing: elong < 180,
    phaseName: moonPhaseName(elong),
    distKm: b.distAu * 149597870.7,
  };
}

export function planetInfo(planet, date, lat, lon, opts) {
  const p = typeof planet === 'string' ? PLANETS.find((x) => x.id === planet) : planet;
  const b = bodyInfo(p.body, date, lat, lon, opts);
  return { ...b, id: p.id, type: 'planet', name: p.name, color: p.color };
}

/**
 * Sun, Moon and planets Mercury..Neptune. Uranus and Neptune are included with
 * their real magnitude (5.7 / 7.8) so callers hide them by `limitMag`.
 */
export function allBodies(date, lat, lon, opts) {
  return [
    sunInfo(date, lat, lon, opts),
    moonInfo(date, lat, lon, opts),
    ...PLANETS.map((p) => planetInfo(p, date, lat, lon, opts)),
  ];
}

/** Sun altitude in degrees (geometric) for the observer. */
export const sunAltitude = (date, lat, lon) => sunInfo(date, lat, lon).alt;
