// "What is up tonight" computations: twilight, brightest star, planets, Moon, well placed
// constellations, fact of the day. Pure functions (no DOM) so they run in Node tests.
import { Astronomy, equatorialToHorizontal, sunInfo, moonInfo, planetInfo, PLANETS } from '../astro.js';
import { compassPoint } from '../format.js';
import facts from '../../data/learn/facts.js';
import { LESSONS } from '../../data/learn/constellations.js';

const obs = (lat, lon) => new Astronomy.Observer(lat, lon, 0);
const toDate = (t) => (t ? t.date : null);

/** Sun altitude and the main twilight times around `date`. Any time may be null (polar latitudes). */
export function sunEvents(date, lat, lon) {
  const o = obs(lat, lon);
  const sunAlt = sunInfo(date, lat, lon).alt;
  const back = new Date(date.getTime() - 20 * 3600000);
  const sunset = sunAlt > -0.8 ? toDate(Astronomy.SearchRiseSet('Sun', o, -1, date, 2))
    : toDate(Astronomy.SearchRiseSet('Sun', o, -1, back, 1));
  const from = sunAlt > -0.8 ? sunset : date;
  const sunrise = from ? toDate(Astronomy.SearchRiseSet('Sun', o, +1, from, 2)) : null;
  const dusk = sunset ? toDate(Astronomy.SearchAltitude('Sun', o, -1, new Date(sunset.getTime() - 3600000), 1, -18)) : null;
  return { sunAlt, sunset, sunrise, dark: dusk };
}

/** The night to look at: from now (or sunset, if it is still day) to the next sunrise. */
export function nightWindow(date, lat, lon) {
  const ev = sunEvents(date, lat, lon);
  const start = ev.sunAlt > -0.8 && ev.sunset ? ev.sunset : date;
  const end = ev.sunrise || new Date(start.getTime() + 11 * 3600000);
  return { start, end, ...ev };
}

/** A moment when the sky is dark enough to judge: now if it is night, else the evening twilight. */
export function referenceTime(date, lat, lon) {
  if (sunInfo(date, lat, lon).alt < -6) return date;
  const t = toDate(Astronomy.SearchAltitude('Sun', obs(lat, lon), -1, date, 1, -12));
  return t || date;
}

export function brightestStarNow(catalog, date, lat, lon, minAlt = 10) {
  let best = null;
  for (let i = 0; i < catalog.count; i++) {
    const m = catalog.mag[i];
    if (best && m >= catalog.mag[best.index]) continue;
    const r = catalog.rows[i];
    const h = equatorialToHorizontal(r[0], r[1], date, lat, lon);
    if (h.alt >= minAlt) best = { index: i, alt: h.alt, az: h.az };
  }
  return best;
}

const planetWord = (alt) => (alt < 20 ? 'bajito' : alt < 50 ? 'a media altura' : 'bien alto');
const hm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Plain-Spanish place + time of a planet. */
export function planetPhrase({ az, alt, atStart, atEnd, time }) {
  const dir = `hacia el ${compassPoint(az)}`;
  const when = atStart ? 'desde que oscurece' : time.getHours() < 7 ? `de madrugada (a eso de las ${hm(time)})` : atEnd ? 'hasta el amanecer' : `a eso de las ${hm(time)}`;
  return `${dir}, ${planetWord(alt)}, ${when}`;
}

/** Planets (Mercury to Saturn) above 8 degrees during the dark part of the night window. */
export function visiblePlanets(date, lat, lon) {
  const win = nightWindow(date, lat, lon);
  const steps = [];
  for (let t = win.start.getTime(); t <= win.end.getTime(); t += 20 * 60000) {
    const d = new Date(t);
    if (sunInfo(d, lat, lon).alt < -4) steps.push(d);
  }
  const out = [];
  for (const p of PLANETS.filter((x) => !['uranus', 'neptune'].includes(x.id))) {
    let first = null;
    let last = null;
    let best = null;
    for (const d of steps) {
      const b = planetInfo(p, d, lat, lon);
      if (b.alt < 8) continue;
      first ||= { d, b };
      last = { d, b };
      if (!best || b.alt > best.b.alt) best = { d, b };
    }
    if (!best) continue;
    const now = planetInfo(p, date, lat, lon);
    const atStart = first.d.getTime() === steps[0].getTime();
    const atEnd = last.d.getTime() === steps[steps.length - 1].getTime();
    const pick = atStart && !atEnd ? first : best; // evening planets: describe where they are first
    out.push({
      id: p.id, name: p.name, mag: now.mag, from: first.d, to: last.d, best: best.b.alt, now,
      text: planetPhrase({ az: pick.b.az, alt: pick.b.alt, atStart: atStart && pick === first, atEnd: atEnd && pick === last, time: pick.d }),
    });
  }
  return out.sort((a, b) => a.mag - b.mag);
}

export function moonReport(date, lat, lon) {
  const m = moonInfo(date, lat, lon);
  const pct = Math.round(m.fraction * 100);
  let bother;
  if (m.fraction < 0.15) bother = 'Casi no hay Luna: es una noche ideal para ver estrellas débiles.';
  else if (m.fraction < 0.5) bother = m.alt > 0 ? 'La Luna ilumina un poco, pero se ven bien las estrellas.' : 'La Luna no está en el cielo ahora: no molesta.';
  else bother = m.alt > 0 ? 'La Luna es grande y brillante: tapa las estrellas más débiles.' : 'Hay mucha Luna, pero ahora no está en el cielo.';
  return { name: m.phaseName, pct, waxing: m.waxing, alt: m.alt, az: m.az, bother, info: m };
}

/** Lesson constellations that are high now, easiest first. */
export function wellPlaced(catalog, date, lat, lon, n = 4) {
  const rows = Object.entries(LESSONS).map(([code, l]) => {
    const c = catalog.constellations.get(code);
    const h = equatorialToHorizontal(c.ra, c.dec, date, lat, lon);
    return { code, nivel: l.nivel, alt: h.alt, az: h.az, score: (4 - l.nivel) * 25 + Math.min(h.alt, 70) };
  });
  const high = rows.filter((r) => r.alt >= 30);
  const pool = high.length >= 3 ? high : rows.filter((r) => r.alt >= 15);
  return pool.sort((a, b) => b.score - a.score).slice(0, n);
}

export const conAlt = (catalog, code, date, lat, lon) => {
  const c = catalog.constellations.get(code);
  return equatorialToHorizontal(c.ra, c.dec, date, lat, lon).alt;
};

/** Deterministic fact for a calendar day (local time). */
export function factOfDay(date) {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  return facts[((day % facts.length) + facts.length) % facts.length];
}

export function greeting(date) {
  const h = date.getHours();
  if (h >= 6 && h < 13) return 'Buen día';
  if (h >= 13 && h < 20) return 'Buenas tardes';
  return 'Buenas noches';
}
export { hm as clock };
