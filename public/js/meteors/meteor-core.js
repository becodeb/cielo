// Meteor shower math: peak dates from solar longitude, radiant drift, activity
// falloff and the expected hourly rate. Pure functions (unit tested).
import { Astronomy, moonInfo, sunAltitude, equatorialToHorizontal, angDiff, DEG, RAD, normDeg } from '../astro.js';

const DAY = 86400000;
const MEAN_SUN_RATE = 0.9856; // degrees of solar longitude per day

/** Ecliptic longitude of the Sun (degrees) on the J2000 ecliptic, as in the IMO calendar. */
export function solarLongitudeJ2000(date) {
  const v = Astronomy.GeoVector('Sun', date, false);
  const e = Astronomy.RotateVector(Astronomy.Rotation_EQJ_ECL(), v);
  return normDeg(Math.atan2(e.y, e.x) * RAD);
}

/** Time (ms) when the Sun reaches `lambda` near `guessMs`. */
export function timeOfSolarLongitude(lambda, guessMs) {
  let t = guessMs;
  for (let i = 0; i < 8; i++) {
    const d = angDiff(solarLongitudeJ2000(new Date(t)), lambda);
    t += (d / MEAN_SUN_RATE) * DAY;
    if (Math.abs(d) < 1e-4) break;
  }
  return t;
}

/** Peak instant (ms) of a shower in calendar year `year`. */
const peakMemo = new Map();
export function peakTime(sh, year) {
  const key = `${sh.id}-${year}`;
  let t = peakMemo.get(key);
  if (t === undefined) {
    const [m, d] = sh.peak.approx.split('-').map(Number);
    t = timeOfSolarLongitude(sh.peak.lambda, Date.UTC(year, m - 1, d, 12));
    peakMemo.set(key, t);
  }
  return t;
}

/** Peak closest to `date` (previous, this or next year). */
export function nearestPeak(sh, date) {
  const y = date.getUTCFullYear();
  const c = [y - 1, y, y + 1].map((yy) => peakTime(sh, yy));
  return c.reduce((best, t) => (Math.abs(t - date) < Math.abs(best - date) ? t : best));
}

/** First peak at or after `date` minus a grace period (default 12 h). */
export function nextPeak(sh, date, graceMs = 12 * 3600000) {
  const y = date.getUTCFullYear();
  return [y, y + 1].map((yy) => peakTime(sh, yy)).find((t) => t >= date.getTime() - graceMs);
}

const md = (s) => { const [m, d] = s.split('-').map(Number); return m * 100 + d; };

/** Inside the shower's active window (month/day, UTC; handles the year wrap). */
export function inWindow(sh, date) {
  const x = (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
  const a = md(sh.active.start);
  const b = md(sh.active.end);
  return a <= b ? x >= a && x <= b : x >= a || x <= b;
}

/** Activity relative to the peak ZHR: 10^(-B |dLambda|) inside the window, else 0. */
export function activityFactor(sh, date) {
  if (!inWindow(sh, date)) return 0;
  const d = Math.abs(angDiff(solarLongitudeJ2000(date), sh.peak.lambda));
  return 10 ** (-sh.decayPerDegree * d);
}

/** Radiant (J2000 degrees) on `date`, drifting linearly from the peak position. */
export function radiantAt(sh, date) {
  const days = Math.max(-30, Math.min(30, (date.getTime() - nearestPeak(sh, date)) / DAY));
  return {
    ra: normDeg(sh.radiant.ra + sh.radiant.driftRa * days),
    dec: Math.max(-90, Math.min(90, sh.radiant.dec + sh.radiant.driftDec * days)),
  };
}

/** Highest altitude the radiant ever reaches from latitude `lat` (degrees). */
export const maxRadiantAlt = (sh, lat) => 90 - Math.abs(lat - sh.radiant.dec);

/** Limiting magnitude lost to moonlight: 0 with the Moon down, up to about 2 with a high full Moon. */
export function moonPenalty(moonAltDeg, illuminatedFraction) {
  if (moonAltDeg <= 0) return 0;
  return 2 * illuminatedFraction * Math.sqrt(Math.sin(moonAltDeg * DEG));
}

/** Observer limiting magnitude: the user's own value (or 6.0) minus the Moon penalty. */
export function limitingMag(base, moonAlt, moonFraction) {
  const b = Number.isFinite(base) ? base : 6.0;
  return Math.max(3, b - moonPenalty(moonAlt, moonFraction));
}

/** HR = ZHR * activity * sin(h) * r^(LM - 6.5), zero with the radiant under the horizon. */
export function hourlyRate({ zhr, factor = 1, altDeg, r, lm }) {
  if (!(altDeg > 0)) return 0;
  return zhr * factor * Math.sin(altDeg * DEG) * r ** (lm - 6.5);
}

/** Everything about one shower at one instant for one observer. */
export function rateNow(sh, date, lat, lon, baseLimit) {
  const rad = radiantAt(sh, date);
  const h = equatorialToHorizontal(rad.ra, rad.dec, date, lat, lon);
  const moon = moonInfo(date, lat, lon);
  const lm = limitingMag(baseLimit, moon.alt, moon.fraction);
  const factor = activityFactor(sh, date);
  return {
    alt: h.alt, az: h.az, ra: rad.ra, dec: rad.dec, factor, lm,
    moonAlt: moon.alt, moonFraction: moon.fraction,
    hr: hourlyRate({ zhr: sh.zhr, factor, altDeg: h.alt, r: sh.r, lm }),
  };
}

/** Dark window (Sun below -12 degrees) containing `date`, or the next one. {start, end} in ms. */
export function nightWindow(date, lat, lon) {
  const step = 10 * 60000;
  const dark = (t) => sunAltitude(new Date(t), lat, lon) < -12;
  let t = date.getTime();
  if (dark(t)) {
    let s = t;
    for (let i = 0; i < 100 && dark(s - step); i++) s -= step;
    t = s;
  } else {
    let i = 0;
    while (i++ < 200 && !dark(t)) t += step;
    if (!dark(t)) return null; // no astronomical night (high latitudes in summer)
  }
  let e = t;
  for (let i = 0; i < 100 && dark(e + step); i++) e += step;
  return { start: t, end: e };
}

/** Best moment tonight: max expected rate over the dark window. */
export function bestHour(sh, date, lat, lon, baseLimit) {
  const win = nightWindow(date, lat, lon);
  if (!win) return null;
  let best = null;
  for (let t = Math.max(win.start, date.getTime()); t <= win.end; t += 15 * 60000) {
    const r = rateNow(sh, new Date(t), lat, lon, baseLimit);
    if (!best || r.hr > best.hr) best = { t, ...r };
  }
  return best && { ...best, window: win };
}
