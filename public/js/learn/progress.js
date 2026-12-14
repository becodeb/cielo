// Lesson progress (localStorage): vista (opened), encontrada (found in the sky), aprobada (quiz passed).
import { store } from './store.js';
import { LESSONS } from '../../data/learn/constellations.js';
import { conAlt, referenceTime } from './skynow.js';

export const getProgress = () => store.get('progress', {});
export function mark(code, key) {
  const p = getProgress();
  p[code] = { ...(p[code] || {}), [key]: true };
  store.set('progress', p);
}
export function summary() {
  const p = getProgress();
  const codes = Object.keys(LESSONS);
  const n = (k) => codes.filter((c) => p[c]?.[k]).length;
  return { total: codes.length, seen: n('seen'), found: n('found'), passed: n('passed') };
}
export const statusOf = (code) => {
  const p = getProgress()[code] || {};
  return p.passed ? 'aprobada' : p.found ? 'encontrada' : p.seen ? 'vista' : '';
};

/** Lessons ordered by beginner level, those visible now first inside each level. */
export function pathOrder(app) {
  const { lat, lon } = app.location;
  const ref = referenceTime(app.date, lat, lon);
  return Object.keys(LESSONS)
    .map((code) => ({ code, nivel: LESSONS[code].nivel, alt: conAlt(app.catalog, code, ref, lat, lon) }))
    .sort((a, b) => a.nivel - b.nivel || (b.alt >= 20) - (a.alt >= 20) || b.alt - a.alt);
}

/** The next lesson to do: first not-yet-seen in path order, preferring what is up now. */
export function nextLesson(app) {
  const p = getProgress();
  const order = pathOrder(app);
  const pending = order.filter((o) => !p[o.code]?.seen);
  const pool = pending.length ? pending : order.filter((o) => !p[o.code]?.passed);
  return (pool.find((o) => o.alt >= 20) || pool[0] || order[0]).code;
}
