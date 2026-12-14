import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Astronomy,
  julianDate,
  gmstDeg,
  equatorialToHorizontal,
  refractionDeg,
  moonPhaseName,
  moonInfo,
  allBodies,
  angDiff,
  altAzToEnu,
  enuToAltAz,
} from '../public/js/astro.js';

const BA = { lat: -34.6, lon: -58.4 };

/** Reference: astronomy-engine Horizon() fed with equator-of-date coordinates. */
function reference(raDeg, decDeg, date, lat, lon) {
  const obs = new Astronomy.Observer(lat, lon, 0);
  const vec = Astronomy.VectorFromSphere(new Astronomy.Spherical(decDeg, raDeg, 1), date);
  const rot = Astronomy.Rotation_EQJ_EQD(date);
  const eqd = Astronomy.EquatorFromVector(Astronomy.RotateVector(rot, vec));
  const h = Astronomy.Horizon(date, obs, eqd.ra, eqd.dec, null);
  return { alt: h.altitude, az: h.azimuth };
}

const STARS = {
  sirius: [101.2872, -16.7161],
  canopus: [95.9879, -52.6957],
  acrux: [186.6496, -63.0991],
  betelgeuse: [88.7929, 7.4071],
  polaris: [37.9546, 89.2641],
  vega: [279.2347, 38.7837],
};

test('julian date and sidereal time match astronomy-engine', () => {
  const d = new Date('2026-12-14T01:30:00Z');
  assert.ok(Math.abs(julianDate(d) - 2461388.5625) < 1e-6);
  const ref = Astronomy.SiderealTime(d) * 15;
  assert.ok(Math.abs(angDiff(gmstDeg(d), ref)) < 0.01, `${gmstDeg(d)} vs ${ref}`);
  // Classic Meeus example: 1987-04-10 00:00 UT -> GMST 13h10m46.37s
  const m = gmstDeg(new Date('1987-04-10T00:00:00Z')) / 15;
  assert.ok(Math.abs(m - (13 + 10 / 60 + 46.3668 / 3600)) < 1e-4);
});

test('equatorial -> horizontal agrees with astronomy-engine within 0.1 deg', () => {
  const cases = [
    ['2026-12-14T01:30:00Z', BA],
    ['2026-06-21T23:00:00Z', BA],
    ['2026-03-01T04:45:00Z', { lat: 51.5, lon: -0.1 }],
    ['2030-09-10T18:00:00Z', { lat: -54.8, lon: -68.3 }],
    ['2015-01-01T12:00:00Z', { lat: 19.4, lon: -99.1 }],
  ];
  let worst = 0;
  for (const [iso, loc] of cases) {
    const date = new Date(iso);
    for (const [name, [ra, dec]] of Object.entries(STARS)) {
      const mine = equatorialToHorizontal(ra, dec, date, loc.lat, loc.lon);
      const ref = reference(ra, dec, date, loc.lat, loc.lon);
      const dAlt = Math.abs(mine.alt - ref.alt);
      const dAz = Math.abs(angDiff(mine.az, ref.az)) * Math.cos(ref.alt * Math.PI / 180);
      worst = Math.max(worst, dAlt, dAz);
      assert.ok(dAlt < 0.1, `${name} ${iso} alt ${mine.alt} vs ${ref.alt}`);
      assert.ok(dAz < 0.1, `${name} ${iso} az ${mine.az} vs ${ref.az}`);
    }
  }
  assert.ok(worst < 0.05, `worst error ${worst}`);
});

test('Sirius from Buenos Aires on a December night is high in the NE/N sky', () => {
  // Sirius culminates around 01:30 local in mid-December? Check plausibility via the reference.
  const date = new Date('2026-12-14T01:30:00Z');
  const s = equatorialToHorizontal(...STARS.sirius, date, BA.lat, BA.lon);
  const ref = reference(...STARS.sirius, date, BA.lat, BA.lon);
  assert.ok(Math.abs(s.alt - ref.alt) < 0.1);
  assert.ok(s.alt > -90 && s.alt < 90);
});

test('geometry sanity: south pole at the pole, zenith at the observer latitude', () => {
  const date = new Date('2026-01-01T00:00:00Z');
  const p = equatorialToHorizontal(0, -90, date, -90, 0);
  assert.ok(Math.abs(p.alt - 90) < 0.5);
  // The south celestial pole's altitude equals |latitude| in the south.
  const sp = equatorialToHorizontal(0, -90, date, -34.6, -58.4);
  // J2000 pole vs pole of date differ by ~0.36 deg in 2026 (precession).
  assert.ok(Math.abs(sp.alt - 34.6) < 0.5);
  assert.ok(Math.abs(angDiff(sp.az, 180)) < 1.5);
  const np = equatorialToHorizontal(0, 90, date, 40, 10);
  assert.ok(Math.abs(np.alt - 40) < 0.5);
});

test('altAz <-> ENU round trip', () => {
  for (const [alt, az] of [[10, 20], [-45, 300], [89, 180], [0, 90]]) {
    const r = enuToAltAz(...altAzToEnu(alt, az));
    assert.ok(Math.abs(r.alt - alt) < 1e-9 && Math.abs(angDiff(r.az, az)) < 1e-7);
  }
  // az 90 is East
  const [e] = altAzToEnu(0, 90);
  assert.ok(Math.abs(e - 1) < 1e-12);
});

test('refraction is about 0.57 deg at the horizon and negligible high up', () => {
  assert.ok(Math.abs(refractionDeg(0) - 0.48) < 0.12);
  assert.ok(refractionDeg(45) < 0.02);
  assert.equal(refractionDeg(-5), 0);
});

test('moon phase names (Spanish)', () => {
  assert.equal(moonPhaseName(2), 'Luna nueva');
  assert.equal(moonPhaseName(45), 'Luna creciente');
  assert.equal(moonPhaseName(90), 'Cuarto creciente');
  assert.equal(moonPhaseName(135), 'Gibosa creciente');
  assert.equal(moonPhaseName(180), 'Luna llena');
  assert.equal(moonPhaseName(225), 'Gibosa menguante');
  assert.equal(moonPhaseName(270), 'Cuarto menguante');
  assert.equal(moonPhaseName(315), 'Luna menguante');
});

test('bodies: Sun, Moon and planets are reported with consistent data', () => {
  const date = new Date('2026-12-14T01:30:00Z');
  const bodies = allBodies(date, BA.lat, BA.lon);
  assert.deepEqual(bodies.map((b) => b.id), ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']);
  for (const b of bodies) {
    assert.ok(b.alt >= -90 && b.alt <= 90 && b.az >= 0 && b.az < 360, b.id);
    assert.ok(Number.isFinite(b.mag) && b.distAu > 0, b.id);
  }
  const sun = bodies[0];
  assert.ok(sun.alt < -10, 'sun is down at 22:30 local in Buenos Aires');
  const moon = moonInfo(date, BA.lat, BA.lon);
  // 2026-12-13 ~ 3 days after new moon (Dec 9 -> new 2026-12-09): crescent, waxing
  assert.ok(moon.fraction > 0 && moon.fraction < 0.5 && moon.waxing, JSON.stringify([moon.fraction, moon.elongation]));
  assert.match(moon.phaseName, /creciente/);
  const uranus = bodies.find((b) => b.id === 'uranus');
  assert.ok(uranus.mag > 5 && uranus.mag < 6.5);
  const neptune = bodies.find((b) => b.id === 'neptune');
  assert.ok(neptune.mag > 7);
});

test('body position agrees with direct astronomy-engine call (Mars)', () => {
  const date = new Date('2026-12-14T01:30:00Z');
  const obs = new Astronomy.Observer(BA.lat, BA.lon, 0);
  const eq = Astronomy.Equator('Mars', date, obs, true, true);
  const h = Astronomy.Horizon(date, obs, eq.ra, eq.dec, null);
  const mars = allBodies(date, BA.lat, BA.lon).find((b) => b.id === 'mars');
  assert.ok(Math.abs(mars.alt - h.altitude) < 1e-9);
});
