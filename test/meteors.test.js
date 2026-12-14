import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  solarLongitudeJ2000, peakTime, nextPeak, inWindow, activityFactor, radiantAt, hourlyRate,
  moonPenalty, limitingMag, rateNow, bestHour, maxRadiantAlt,
} from '../public/js/meteors/meteor-core.js';

const { showers } = JSON.parse(fs.readFileSync(new URL('../public/data/meteor-showers.json', import.meta.url)));
const get = (id) => showers.find((s) => s.id === id);
const BA = { lat: -34.6, lon: -58.4 };

test('data file has the major showers with the required fields', () => {
  for (const id of ['QUA', 'LYR', 'ETA', 'SDA', 'PER', 'DRA', 'ORI', 'STA', 'NTA', 'LEO', 'GEM', 'URS', 'ACE', 'PUP']) assert.ok(get(id), id);
  for (const s of showers) {
    for (const k of ['name', 'code', 'zhr', 'r', 'velocity', 'parent', 'curiosity']) assert.ok(s[k] !== undefined, `${s.id}.${k}`);
    assert.ok(s.peak.lambda >= 0 && s.peak.lambda < 360);
    assert.ok(/^\d\d-\d\d$/.test(s.active.start) && /^\d\d-\d\d$/.test(s.active.end));
  }
});

test('solar longitude: equinox and solstice (J2000 ecliptic = of-date minus ~0.37 deg precession)', () => {
  const eq = solarLongitudeJ2000(new Date('2026-03-20T14:46:00Z'));
  assert.ok(Math.abs(eq - 359.63) < 0.05, String(eq));
  const sol = solarLongitudeJ2000(new Date('2026-12-21T20:50:00Z'));
  assert.ok(Math.abs(sol - 269.63) < 0.05, String(sol));
});

test('Geminids peak (lambda 262.2) falls on Dec 14 and the Quadrantids on Jan 3-4', () => {
  const g = new Date(peakTime(get('GEM'), 2026));
  assert.equal(g.getUTCMonth(), 11);
  assert.ok(g.getUTCDate() >= 13 && g.getUTCDate() <= 15, g.toISOString());
  const q = new Date(peakTime(get('QUA'), 2027));
  assert.equal(q.getUTCMonth(), 0);
  assert.ok(q.getUTCDate() >= 3 && q.getUTCDate() <= 4, q.toISOString());
  // next peak after mid-December 2026 for the Quadrantids is in January 2027
  assert.equal(new Date(nextPeak(get('QUA'), new Date('2026-12-14T00:00:00Z'))).getUTCFullYear(), 2027);
});

test('active windows, including the year wrap', () => {
  assert.ok(inWindow(get('GEM'), new Date('2026-12-14T12:00:00Z')));
  assert.ok(!inWindow(get('GEM'), new Date('2026-12-30T12:00:00Z')));
  assert.ok(inWindow(get('QUA'), new Date('2026-12-30T12:00:00Z')));
  assert.ok(inWindow(get('QUA'), new Date('2027-01-05T12:00:00Z')));
  assert.ok(!inWindow(get('QUA'), new Date('2027-03-05T12:00:00Z')));
});

test('activity is 1 at the peak and falls away from it', () => {
  const g = get('GEM');
  const peak = new Date(peakTime(g, 2026));
  assert.ok(Math.abs(activityFactor(g, peak) - 1) < 0.01);
  const later = activityFactor(g, new Date(peak.getTime() + 3 * 86400000));
  assert.ok(later < 0.2 && later > 0.01, String(later));
});

test('HR formula: ZHR sin(h) r^(LM-6.5)', () => {
  const hr = hourlyRate({ zhr: 150, altDeg: 30, r: 2.6, lm: 6.5 });
  assert.ok(Math.abs(hr - 75) < 1e-9);
  assert.ok(Math.abs(hourlyRate({ zhr: 100, altDeg: 90, r: 2, lm: 5.5 }) - 50) < 1e-9);
  assert.equal(hourlyRate({ zhr: 150, altDeg: -5, r: 2.6, lm: 6.5 }), 0);
  assert.ok(hourlyRate({ zhr: 100, altDeg: 45, r: 2.5, lm: 4 }) < hourlyRate({ zhr: 100, altDeg: 45, r: 2.5, lm: 6 }));
});

test('moon penalty and limiting magnitude', () => {
  assert.equal(moonPenalty(-10, 1), 0);
  assert.ok(Math.abs(moonPenalty(90, 1) - 2) < 1e-9);
  assert.ok(moonPenalty(30, 0.3) < moonPenalty(30, 1));
  assert.equal(limitingMag(6, -5, 1), 6);
  assert.equal(limitingMag(undefined, -5, 1), 6);
  assert.ok(limitingMag(4, 60, 1) < 4);
  assert.ok(limitingMag(3, 80, 1) >= 3); // never below 3
});

test('radiant drift moves linearly with the days from the peak', () => {
  const g = get('GEM');
  const peak = new Date(peakTime(g, 2026));
  const at0 = radiantAt(g, peak);
  assert.ok(Math.abs(at0.ra - g.radiant.ra) < 0.01 && Math.abs(at0.dec - g.radiant.dec) < 0.01);
  const at3 = radiantAt(g, new Date(peak.getTime() + 3 * 86400000));
  assert.ok(Math.abs(at3.ra - (g.radiant.ra + 3 * g.radiant.driftRa)) < 0.01);
  assert.ok(Math.abs(at3.dec - (g.radiant.dec + 3 * g.radiant.driftDec)) < 0.01);
});

test('rates from Buenos Aires: Geminids visible low in the north, Perseids and Ursids never', () => {
  assert.ok(Math.abs(maxRadiantAlt(get('GEM'), BA.lat) - 22.4) < 0.5);
  assert.ok(maxRadiantAlt(get('PER'), BA.lat) < 0);
  const night = new Date('2026-12-14T20:00:00Z');
  const best = bestHour(get('GEM'), night, BA.lat, BA.lon, 6);
  assert.ok(best.hr > 10 && best.hr < 100, String(best.hr));
  assert.ok(best.alt > 10 && best.alt < 23);
  assert.ok(best.t >= best.window.start && best.t <= best.window.end);
  const dim = bestHour(get('GEM'), night, BA.lat, BA.lon, 4);
  assert.ok(dim.hr < best.hr, 'a worse sky shows fewer meteors');
  const never = rateNow(get('PER'), night, BA.lat, BA.lon, 6);
  assert.equal(never.hr, 0);
});
