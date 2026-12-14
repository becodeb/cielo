import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from './helpers-catalog.js';
import ladders from '../public/data/learn/ladders.js';
import { brightestStarNow, factOfDay, nightWindow, referenceTime, visiblePlanets, wellPlaced, moonReport, planetPhrase } from '../public/js/learn/skynow.js';
import { limitFromAnswers, describeLimit, pickLadder, clampLimit, magPlain, nudgeLimit, setupMagnitude, setShowAll, DEFAULT_HOME_LIMIT } from '../public/js/learn/magnitude.js';
import { makeOptions, pickNext, record, constellationQuestion, starQuestion } from '../public/js/learn/quiz.js';

const LAT = -34.6;
const LON = -58.4;
const NIGHT = new Date('2026-12-15T02:00:00Z'); // 23:00 in Buenos Aires

// deterministic rng
const seeded = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

test('brightest star above 10 deg from Buenos Aires, 2026-12-14 23:00 local, is Sirius', () => {
  const b = brightestStarNow(catalog, NIGHT, LAT, LON, 10);
  assert.equal(catalog.starName(b.index), 'Sirio');
  assert.ok(b.alt > 30 && b.alt < 60, `alt ${b.alt}`);
});

test('winter evening: brightest star is bright and above 10 deg', () => {
  const b = brightestStarNow(catalog, new Date('2026-06-22T01:00:00Z'), LAT, LON, 10);
  assert.ok(b.alt >= 10);
  assert.ok(catalog.mag[b.index] < 0.5);
});

test('fact of the day is deterministic per local date and rotates', () => {
  const a = factOfDay(new Date(2026, 11, 14, 9, 0));
  const b = factOfDay(new Date(2026, 11, 14, 23, 59));
  const c = factOfDay(new Date(2026, 11, 15, 0, 1));
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('night window, reference time and moon report are sane', () => {
  const noon = new Date('2026-12-14T15:00:00Z'); // 12:00 local
  const w = nightWindow(noon, LAT, LON);
  assert.ok(w.start > noon && w.end > w.start);
  assert.ok(w.end - w.start < 14 * 3600000);
  const ref = referenceTime(noon, LAT, LON);
  assert.ok(ref > noon);
  assert.equal(referenceTime(NIGHT, LAT, LON).getTime(), NIGHT.getTime());
  const m = moonReport(NIGHT, LAT, LON);
  assert.ok(m.pct >= 0 && m.pct <= 100 && m.bother.length > 10);
});

test('visible planets are sorted by brightness and phrased in Spanish', () => {
  const ps = visiblePlanets(NIGHT, LAT, LON);
  for (let i = 1; i < ps.length; i++) assert.ok(ps[i - 1].mag <= ps[i].mag);
  for (const p of ps) assert.match(p.text, /hacia el .*(bajito|media altura|bien alto)/);
  assert.match(planetPhrase({ az: 270, alt: 12, atStart: true, atEnd: false, time: NIGHT }), /oeste, bajito, desde que oscurece/);
});

test('well placed constellations: 3 to 4 lessons, all above the horizon', () => {
  const w = wellPlaced(catalog, NIGHT, LAT, LON, 4);
  assert.ok(w.length >= 3 && w.length <= 4);
  assert.ok(w.every((r) => r.alt > 15));
  assert.ok(w.some((r) => r.nivel === 1));
});

test('limiting magnitude: mapping and bands', () => {
  const steps = (seenUpTo) => [2.07, 3.35, 4.13, 4.58, 4.95, 5.5, 5.99].map((mag) => ({ mag, seen: mag <= seenUpTo }));
  assert.equal(limitFromAnswers(steps(4.2)), 4.1);
  assert.equal(limitFromAnswers(steps(9)), 6);
  assert.equal(limitFromAnswers(steps(0)), 1.6); // saw nothing: brightest step minus 0.5
  assert.equal(describeLimit(3.4).title, 'Centro de ciudad');
  assert.equal(describeLimit(4.2).title, 'Cielo de ciudad');
  assert.equal(describeLimit(6.0).title, 'Entre campo y barrio');
  assert.equal(describeLimit(6.8).title, 'Cielo de campo muy oscuro');
  assert.equal(clampLimit(4.3), 4.5);
  assert.equal(clampLimit(9), 6);
  assert.match(magPlain(0.5), /ciudad iluminada/);
});

test('ladder picker chooses an area that is high at that time', () => {
  const p = pickLadder(catalog, NIGHT, LAT, LON, ladders);
  assert.ok(p.stars.length >= 7);
  assert.ok(p.stars.every((s, i) => i === 0 || s.mag > p.stars[i - 1].mag));
  assert.ok(Math.min(...p.stars.map((s) => s.alt)) > 20);
  // in winter evening it should pick something else than in summer
  const winter = pickLadder(catalog, new Date('2026-06-22T01:00:00Z'), LAT, LON, ladders);
  assert.notEqual(winter.ladder.id, p.ladder.id);
});

test('settings glue: city default applied, nudge, show all', () => {
  const settings = new Proxy({ limitMag: 6 }, { set(t, k, v) { t[k] = v; return true; } });
  const listeners = [];
  const app = { settings, on: (n, f) => listeners.push(f) };
  setupMagnitude(app);
  assert.equal(settings.homeLimitMag, DEFAULT_HOME_LIMIT);
  assert.equal(settings.limitMag, DEFAULT_HOME_LIMIT);
  nudgeLimit(app, +1);
  assert.equal(settings.limitMag, 4.5);
  setShowAll(app, true);
  assert.equal(settings.limitMag, 6);
  assert.equal(settings.homeLimitMag, 4.5);
  setShowAll(app, false);
  assert.equal(settings.limitMag, 4.5);
  nudgeLimit(app, -1);
  nudgeLimit(app, -1);
  assert.equal(settings.limitMag, 3.5);
});

test('quiz options: 4 unique, one correct', () => {
  for (let seed = 1; seed < 30; seed++) {
    const rng = seeded(seed);
    const q = constellationQuestion({ catalog, date: NIGHT, lat: LAT, lon: LON, rng });
    assert.equal(q.options.length, 4);
    assert.equal(new Set(q.options.map((o) => o.id)).size, 4);
    assert.equal(new Set(q.options.map((o) => o.label)).size, 4);
    assert.equal(q.options.filter((o) => o.id === q.answerId).length, 1);
    const s = starQuestion({ catalog, date: NIGHT, lat: LAT, lon: LON, rng });
    assert.equal(s.options.length, 4);
    assert.equal(new Set(s.options.map((o) => o.label)).size, 4);
    assert.equal(s.options.filter((o) => o.id === s.answerId).length, 1);
    assert.ok(catalog.mag[s.index] < 2.3);
  }
  const o = makeOptions({ id: 'a', label: 'A' }, [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'B' }, { id: 'd', label: 'D' }, { id: 'e', label: 'E' }], seeded(3));
  assert.equal(o.length, 4);
});

test('spaced repetition: a miss comes back two rounds later', () => {
  const stats = {};
  const ids = ['x', 'y', 'z', 'w'];
  record(stats, 'y', false, 5);
  assert.equal(stats.y.dueRound, 7);
  assert.equal(pickNext(ids, stats, 7, seeded(1), 'x'), 'y');
  record(stats, 'y', true, 7);
  assert.equal(stats.y.dueRound, undefined);
});

test('missions: pick by visibility, skip done, fall back', async () => {
  const { pickMission } = await import('../public/js/learn/missions.js');
  const base = { conAlt: () => -10, starAlt: () => -10, dso: () => -10, planets: [], moon: { alt: -5, pct: 50 }, homeLimit: 4 };
  assert.equal(pickMission(base).id, 'brillante');
  const cru = { ...base, conAlt: (c) => (c === 'Cru' ? 50 : -10) };
  assert.equal(pickMission(cru).id, 'cruz');
  const both = { ...cru, planets: [{ id: 'venus', name: 'Venus' }] };
  assert.equal(pickMission(both, ['cruz']).id, 'planeta');
  assert.match(pickMission(both, ['cruz']).text, /Venus/);
  const all = pickMission(both, ['cruz', 'planeta']);
  assert.equal(all.allDone, true);
});
