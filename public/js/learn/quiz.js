// Quiz logic: options, spaced repetition (lite) and question builders. Pure, with injectable rng.
import { LESSONS, SHORT } from '../../data/learn/constellations.js';
import stars from '../../data/learn/stars.js';
import { equatorialToHorizontal } from '../astro.js';

export const shuffle = (arr, rng = Math.random) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/** n unique options (by id and by label) that always include the correct one. */
export function makeOptions(correct, pool, rng = Math.random, n = 4) {
  const ids = new Set([correct.id]);
  const labels = new Set([correct.label]);
  const picked = [correct];
  for (const o of shuffle(pool, rng)) {
    if (ids.has(o.id) || labels.has(o.label)) continue;
    ids.add(o.id);
    labels.add(o.label);
    picked.push(o);
    if (picked.length === n) break;
  }
  return shuffle(picked, rng);
}

/**
 * Spaced repetition lite. stats[id] = {hit, miss, dueRound}. A missed item comes back two rounds later;
 * otherwise items are weighted: unseen x3, mostly-missed x4, just-answered x0.05.
 */
export function pickNext(ids, stats, round, rng = Math.random, lastId = null) {
  const due = ids.filter((id) => stats[id] && stats[id].dueRound !== undefined && stats[id].dueRound <= round && id !== lastId);
  if (due.length) return due.sort((a, b) => stats[a].dueRound - stats[b].dueRound)[0];
  const w = ids.map((id) => {
    const s = stats[id];
    let x = 1;
    if (!s) x = 3;
    else if (s.miss > s.hit) x = 4;
    if (id === lastId) x *= 0.05;
    return x;
  });
  let r = rng() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ids.length; i++) { r -= w[i]; if (r <= 0) return ids[i]; }
  return ids[ids.length - 1];
}

export function record(stats, id, correct, round) {
  const s = (stats[id] ||= { hit: 0, miss: 0 });
  if (correct) { s.hit++; delete s.dueRound; } else { s.miss++; s.dueRound = round + 2; }
  return stats;
}

const altOf = (catalog, ra, dec, date, lat, lon) => equatorialToHorizontal(ra, dec, date, lat, lon).alt;

/** "¿Qué constelación es?" question. Lessons only; prefers ones above 25 degrees at `date`. */
export function constellationQuestion({ catalog, date, lat, lon, stats = {}, round = 0, rng = Math.random, lastId = null, forceCode = null }) {
  const up = Object.keys(LESSONS).filter((code) => {
    const c = catalog.constellations.get(code);
    return altOf(catalog, c.ra, c.dec, date, lat, lon) >= 25;
  });
  const codes = forceCode ? [forceCode] : up.length >= 4 ? up : Object.keys(LESSONS);
  const code = forceCode || pickNext(codes, stats, round, rng, lastId);
  const label = (k) => catalog.constellations.get(k).es;
  const correct = { id: code, label: label(code) };
  const pool = Object.keys(LESSONS).map((k) => ({ id: k, label: label(k) }));
  return { kind: 'con', id: code, code, options: makeOptions(correct, pool, rng), answerId: code, explain: SHORT[code]?.[1] || '' };
}

/** "¿Cuál es esta estrella?" question over the bright stars of the content list. */
export function starQuestion({ catalog, date, lat, lon, stats = {}, round = 0, rng = Math.random, lastId = null }) {
  const cand = stars.filter((s) => {
    const i = catalog.hipIndex.get(s.hip);
    return catalog.mag[i] < 2.3 && s.nivel <= 2 && !catalog.names[s.hip]?.[0]?.startsWith('Polar');
  }).map((s) => {
    const i = catalog.hipIndex.get(s.hip);
    const r = catalog.rows[i];
    return { s, i, id: String(s.hip), label: catalog.starName(i), alt: altOf(catalog, r[0], r[1], date, lat, lon) };
  });
  const up = cand.filter((c) => c.alt >= 15 && c.s.hip !== 11767 && c.s.hip !== 104382);
  const pool = up.length >= 4 ? up : cand;
  const id = pickNext(pool.map((c) => c.id), stats, round, rng, lastId);
  const target = pool.find((c) => c.id === id);
  const options = makeOptions({ id: target.id, label: target.label }, cand.map((c) => ({ id: c.id, label: c.label })), rng);
  return { kind: 'star', id: target.id, hip: target.s.hip, index: target.i, options, answerId: target.id, explain: target.s.kind };
}
