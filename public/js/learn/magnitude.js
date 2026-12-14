// Magnitude matching: the app should show the same stars the user sees in the real sky.
// Pure helpers (no DOM) plus the small settings glue (sync/adjust) used by the panels.
import { equatorialToHorizontal } from '../astro.js';

export const DEFAULT_HOME_LIMIT = 4.0; // a sensible city value until the user does the test
export const MIN_LIMIT = 2;
export const MAX_LIMIT = 6;

export const clampLimit = (v) => Math.max(MIN_LIMIT, Math.min(MAX_LIMIT, Math.round(v * 2) / 2));

/** Faintest star seen. steps: [{mag, seen}] from brightest to faintest. */
export function limitFromAnswers(steps) {
  const seen = steps.filter((s) => s.seen).map((s) => s.mag);
  if (!seen.length) return Math.max(1.5, Math.round((steps[0].mag - 0.5) * 10) / 10);
  return Math.round(Math.max(...seen) * 10) / 10;
}

const BANDS = [
  [6.6, 'Cielo de campo muy oscuro', 'Se ve la Vía Láctea con detalle y hasta miles de estrellas. Es raro y valioso: cuidalo.'],
  [6.1, 'Cielo rural', 'Un cielo oscuro y lindo: la Vía Láctea se ve bien.'],
  [5.6, 'Entre campo y barrio', 'Se ven muchas estrellas; la Vía Láctea se nota con esfuerzo.'],
  [5.1, 'Suburbio con luces', 'Se ven las constelaciones completas, pero el fondo es gris.'],
  [4.6, 'Suburbio o pueblo grande', 'Se ven las estrellas principales de cada constelación, pero las débiles se pierden.'],
  [4.0, 'Cielo de ciudad', 'Se ven unos pocos cientos de estrellas. Las constelaciones se reconocen por sus estrellas más brillantes.'],
  [-9, 'Centro de ciudad', 'Se ven solo unas decenas de estrellas, las más brillantes. Igual alcanza para aprender las constelaciones principales.'],
];
export function describeLimit(limit) {
  const b = BANDS.find(([min]) => limit >= min);
  return { title: b[1], text: b[2] };
}

/** Plain-language brightness of a magnitude, for the cards. */
export function magPlain(m) {
  if (m < 0) return 'Brillantísima: se ve aun con la ciudad muy iluminada.';
  if (m < 1.5) return 'Muy brillante: se ve aun con la ciudad iluminada.';
  if (m < 2.5) return 'Brillante: se ve fácil desde la ciudad.';
  if (m < 3.5) return 'Se ve bien desde la ciudad si el cielo está despejado.';
  if (m < 4.5) return 'Mediana: desde una ciudad grande cuesta; en el barrio se ve.';
  if (m < 5.5) return 'Débil: hace falta un cielo oscuro, fuera de la ciudad.';
  return 'Muy débil: solo con un cielo bien oscuro y ojos acostumbrados.';
}

/** Altitude (deg) of a catalog star index at a date/place. */
export function starAlt(catalog, index, date, lat, lon) {
  const r = catalog.rows[index];
  return equatorialToHorizontal(r[0], r[1], date, lat, lon);
}

/**
 * Choose the ladder whose stars are all well above the horizon at `date`.
 * Returns {ladder, stars:[{hip, index, mag, alt, az}], ok} (ok=false when nothing is high enough).
 */
export function pickLadder(catalog, date, lat, lon, ladders, minAlt = 25) {
  let best = null;
  for (const ladder of ladders) {
    const stars = ladder.hips.map((hip) => {
      const index = catalog.hipIndex.get(hip);
      const h = starAlt(catalog, index, date, lat, lon);
      return { hip, index, mag: catalog.mag[index], alt: h.alt, az: h.az };
    });
    const minA = Math.min(...stars.map((s) => s.alt));
    const mean = stars.reduce((a, s) => a + s.alt, 0) / stars.length;
    const score = Math.min(minA, minAlt) * 10 + mean;
    if (!best || score > best.score) best = { ladder, stars, score, ok: minA >= minAlt };
  }
  return best;
}

// ---- settings glue -------------------------------------------------------

/** Make limitMag follow homeLimitMag (or the full catalog when showAllStars is on). */
export function syncLimit(app) {
  const s = app.settings;
  s.limitMag = s.showAllStars ? MAX_LIMIT : (s.homeLimitMag ?? DEFAULT_HOME_LIMIT);
}

/** First run: pick the city default and apply it. Keeps the user's later changes in sync. */
export function setupMagnitude(app) {
  const s = app.settings;
  if (s.homeLimitMag === undefined) s.homeLimitMag = DEFAULT_HOME_LIMIT;
  if (s.showAllStars === undefined) s.showAllStars = false;
  syncLimit(app);
  // the Cielo panel slider changes limitMag directly: treat that as the user's own choice
  app.on('settings', ({ key, value }) => {
    if (key !== 'limitMag' || s.showAllStars) return;
    if (value !== s.homeLimitMag) s.homeLimitMag = value;
  });
}

export function setHomeLimit(app, value) {
  app.settings.homeLimitMag = Math.max(MIN_LIMIT, Math.min(MAX_LIMIT, value));
  app.settings.showAllStars = false;
  syncLimit(app);
}

/** "Veo más estrellas" (+1) / "Veo menos" (-1): half a magnitude per tap. */
export function nudgeLimit(app, dir) {
  const cur = app.settings.homeLimitMag ?? DEFAULT_HOME_LIMIT;
  setHomeLimit(app, Math.round((cur + dir * 0.5) * 2) / 2);
}

export function setShowAll(app, on) {
  app.settings.showAllStars = Boolean(on);
  syncLimit(app);
}
