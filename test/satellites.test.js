import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareSats, makeObserver, SunTrack, makeCtx, satAt, sunlitFraction, satMagnitude,
  referenceLook, findPasses, sunUnitEci, friendlyName,
} from '../public/js/satellites/sat-core.js';
import { whenLabel, countdown, altWords, brightnessWords } from '../public/js/satellites/sat-text.js';
import { Astronomy } from '../public/js/astro.js';

const TLES = [
  { name: 'ISS (ZARYA)', line1: '1 25544U 98067A   26347.51652240  .00005544  00000+0  10554-3 0  9992', line2: '2 25544  51.6312 132.5563 0007130 125.1061 235.0597 15.49861727599556' },
  { name: 'ISS (NAUKA)', line1: '1 25544U 98067A   26347.51652240  .00005544  00000+0  10554-3 0  9992', line2: '2 25544  51.6312 132.5563 0007130 125.1061 235.0597 15.49861727599556' },
  { name: 'HST', line1: '1 20580U 90037B   26347.19401307  .00005051  00000+0  14850-3 0  9992', line2: '2 20580  28.4741 295.4308 0001969 342.9977  17.0553 15.32612111816043' },
];
const BA = { lat: -34.6, lon: -58.4 };
const sats = prepareSats(TLES);
const iss = sats.find((s) => s.kind === 'iss');

test('prepareSats drops docked station modules and names the ISS in Spanish', () => {
  assert.equal(sats.length, 2);
  assert.equal(friendlyName('ISS (ZARYA)'), 'Estación Espacial Internacional (ISS)');
  assert.equal(iss.stdMag, -1.8);
});

test('shadow: night side is dark, sun side is lit, penumbra in between', () => {
  const sun = [1, 0, 0];
  assert.equal(sunlitFraction([6778, 0, 0], sun), 1); // sun side
  assert.equal(sunlitFraction([-6778, 0, 0], sun), 0); // behind the Earth
  assert.equal(sunlitFraction([0, 6778, 0], sun), 1); // terminator, LEO sees the Sun
  const f = sunlitFraction([-6778 * Math.cos(0.5), 6778 * Math.sin(0.5), 0].map((v, i) => (i === 1 ? v : v)), sun);
  assert.ok(f >= 0 && f <= 1);
  // higher orbit casts the same cylinder: just outside the shadow radius is lit
  assert.equal(sunlitFraction([-20000, 6500, 0], sun), 1);
  assert.equal(sunlitFraction([-20000, 3000, 0], sun), 0);
});

test('sun vector is a unit vector and points to the right side of the sky at noon UTC', () => {
  const s = sunUnitEci(new Date('2026-12-14T12:00:00Z'));
  assert.ok(Math.abs(Math.hypot(...s) - 1) < 1e-9);
  assert.ok(s[2] < -0.3); // southern declination near the December solstice
});

test('look angles match satellite.js reference', () => {
  const obs = makeObserver(BA.lat, BA.lon);
  const track = new SunTrack();
  for (const h of [0, 1.5, 4, 9]) {
    const ms = Date.parse('2026-12-14T00:00:00Z') + h * 3600000;
    const st = satAt(iss, obs, makeCtx(ms, obs, track));
    const ref = referenceLook(iss, BA.lat, BA.lon, ms);
    assert.ok(Math.abs(st.alt - ref.alt) < 0.01, `alt ${st.alt} vs ${ref.alt}`);
    const dAz = Math.abs(((st.az - ref.az + 540) % 360) - 180);
    assert.ok(dAz < 0.01 || st.alt > 89.9, `az ${st.az} vs ${ref.az}`);
    assert.ok(Math.abs(st.range - ref.range) < 0.01);
  }
});

test('ISS lit/dark state follows the Sun vs Earth geometry', () => {
  const obs = makeObserver(BA.lat, BA.lon);
  const track = new SunTrack();
  let lit = 0;
  let dark = 0;
  for (let m = 0; m < 92; m += 2) {
    const st = satAt(iss, obs, makeCtx(Date.parse('2026-12-14T00:00:00Z') + m * 60000, obs, track));
    if (st.sunlit) lit++; else dark++;
    assert.equal(st.mag === null, !st.sunlit);
  }
  assert.ok(lit > 20 && dark > 10, `lit ${lit}, dark ${dark}`); // roughly 60/40 in December
});

test('magnitude: closer and fuller phase is brighter; 90 degrees at 1000 km is the standard', () => {
  assert.ok(Math.abs(satMagnitude(-1.8, 1000, Math.PI / 2) - -1.8) < 1e-9);
  assert.ok(satMagnitude(-1.8, 500, Math.PI / 2) < -1.8);
  assert.ok(satMagnitude(-1.8, 1000, 0.5) < satMagnitude(-1.8, 1000, 2.5));
  assert.ok(Math.abs(satMagnitude(0, 2000, Math.PI / 2) - 5 * Math.log10(2)) < 1e-9);
});

test('pass finder: ordered rise/max/set, visible part inside the pass, dark sky', () => {
  const start = Date.parse('2026-12-14T02:00:00Z');
  const passes = findPasses([iss], { ...BA, startMs: start, days: 3 });
  assert.ok(passes.length >= 2, `expected passes, got ${passes.length}`);
  const obs = makeObserver(BA.lat, BA.lon);
  const track = new SunTrack();
  for (const p of passes) {
    assert.ok(p.start < p.maxT && p.maxT < p.end, 'rise < max < set');
    assert.ok(p.visStart >= p.start - 1000 && p.visEnd <= p.end + 1000 && p.visStart <= p.visEnd);
    assert.ok(p.maxEl >= 10);
    assert.ok(p.peakMag < 5.5);
    assert.ok(makeCtx(p.peakMagT, obs, track).sunAlt < -6, 'sky is dark at the brightest moment');
    // the culmination is a real maximum
    const at = (t) => satAt(iss, obs, makeCtx(t, obs, track)).alt;
    assert.ok(at(p.maxT) >= at(p.maxT - 20000) && at(p.maxT) >= at(p.maxT + 20000));
    assert.ok(Math.abs(at(p.start + 1500)) < 2, 'starts at the horizon');
  }
  for (let i = 1; i < passes.length; i++) assert.ok(passes[i].start >= passes[i - 1].start);
});

test('text helpers', () => {
  const now = new Date(2026, 11, 14, 10, 0);
  assert.equal(whenLabel(new Date(2026, 11, 14, 21, 43), now), 'hoy 21:43');
  assert.equal(whenLabel(new Date(2026, 11, 15, 5, 2), now), 'mañana 05:02');
  assert.match(whenLabel(new Date(2026, 11, 19, 21, 43), now), /^sáb 19\/12 21:43$/);
  assert.equal(countdown(12 * 60000), 'en 12 min');
  assert.equal(altWords(80), 'casi justo arriba tuyo');
  assert.match(brightnessWords(-2), /Sirio/);
  void Astronomy;
});
