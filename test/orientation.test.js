import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deviceMatrix, viewVectors, vectorsToView, deviceToView, addAzimuth, iosStyleHeading,
  VectorSmoother, AngleSmoother,
} from '../public/js/orientation.js';
import { makeBasis, viewScale, projectVec } from '../public/js/projection.js';
import { altAzToEnu, angDiff } from '../public/js/astro.js';
import { declination } from '../public/js/geomag.js';

const near = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) < eps, `${msg} ${a} vs ${b}`);
const azNear = (a, b, eps = 1e-6) => assert.ok(Math.abs(angDiff(a, b)) < eps, `az ${a} vs ${b}`);

test('flat on a table, screen up: the back camera looks at the ground (nadir)', () => {
  const v = deviceToView(0, 0, 0, 0);
  near(v.alt, -90);
});

test('flat, screen down (camera to the sky): zenith', () => {
  const v = deviceToView(0, 180, 0, 0);
  near(v.alt, 90);
  azNear(v.az, 0); // top of the phone points South here, so the view "az" convention gives North
});

test('upright phone pointing at the horizon in the four cardinal directions', () => {
  for (const [alpha, az] of [[0, 0], [270, 90], [180, 180], [90, 270]]) {
    const v = deviceToView(alpha, 90, 0, 0);
    near(v.alt, 0, 1e-6, `alt for alpha ${alpha}`);
    azNear(v.az, az);
    near(v.roll, 0, 1e-6, `roll for alpha ${alpha}`);
  }
});

test('tilting the upright phone up or down changes altitude', () => {
  near(deviceToView(0, 135, 0, 0).alt, 45);
  near(deviceToView(0, 60, 0, 0).alt, -30);
  azNear(deviceToView(0, 135, 0, 0).az, 0);
  near(deviceToView(0, 135, 0, 0).roll, 0, 1e-9);
});

test('landscape: roll is +/-90 degrees and heading is unchanged', () => {
  near(deviceToView(0, 90, 0, 90).roll, Math.PI / 2);
  near(deviceToView(0, 90, 0, 270).roll, -Math.PI / 2);
  near(Math.abs(deviceToView(0, 90, 0, 180).roll), Math.PI);
  azNear(deviceToView(0, 90, 0, 90).az, 0);
});

test('tilting the phone clockwise about the camera axis gives positive roll', () => {
  const R0 = deviceMatrix(0, 90, 0);
  const t = (30 * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const Ry = [c, 0, s, 0, 1, 0, -s, 0, c]; // about the North axis: top of the phone leans East
  const R = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => Ry[i * 3] * R0[j] + Ry[i * 3 + 1] * R0[3 + j] + Ry[i * 3 + 2] * R0[6 + j]));
  const { f, u } = viewVectors(R, 0);
  const v = vectorsToView(f, u);
  near(v.az, 0, 1e-6);
  near(v.alt, 0, 1e-6);
  near(v.roll, t, 1e-9);
});

test('pointing the phone at an object puts it at the centre of the screen', () => {
  const W = 390;
  const H = 844;
  const k = viewScale(70, W, H);
  for (const [az, alt] of [[10, 20], [200, 60], [95, -10], [300, 45], [180, 0]]) {
    const v = deviceToView(-az, 90 + alt, 0, 0);
    azNear(v.az, az, 1e-6);
    near(v.alt, alt, 1e-6);
    const b = makeBasis(v.az, v.alt, v.roll);
    const out = [0, 0];
    const target = altAzToEnu(alt, az);
    const d = projectVec(b, k, W / 2, H / 2, ...target, out);
    near(out[0], W / 2, 1e-6);
    near(out[1], H / 2, 1e-6);
    near(d, 1, 1e-9);
  }
});

test('a star east of where the phone points is drawn to the right', () => {
  const k = viewScale(70, 390, 844);
  const v = deviceToView(0, 90, 0, 0); // facing North
  const b = makeBasis(v.az, v.alt, v.roll);
  const out = [0, 0];
  projectVec(b, k, 195, 422, ...altAzToEnu(0, 20), out);
  assert.ok(out[0] > 195);
});

test('declination shift: adding -9 deg to a north heading gives 351', () => {
  const { f } = viewVectors(deviceMatrix(0, 90, 0), 0);
  const g = addAzimuth(f, -9);
  const { az } = vectorsToView(g, [0, 0, 1]);
  near(az, 351, 1e-9);
});

test('iOS-style heading: upright uses the camera direction, flat uses the top edge', () => {
  let { f, u } = viewVectors(deviceMatrix(270, 90, 0), 0);
  near(iosStyleHeading(f, u), 90, 1e-6);
  ({ f, u } = viewVectors(deviceMatrix(270, 0, 0), 0)); // flat, top pointing East
  near(iosStyleHeading(f, u), 90, 1e-6);
});

test('smoothing across the 359 -> 1 wrap never swings through 180', () => {
  const sm = new VectorSmoother();
  const seen = [];
  for (const az of [358, 359, 0, 1, 2, 359, 1, 0]) {
    const { f, u } = viewVectors(deviceMatrix(-az, 90, 0), 0);
    const s = sm.push(f, u);
    seen.push(vectorsToView(s.f, s.u).az);
  }
  for (const a of seen) assert.ok(Math.abs(angDiff(a, 0)) < 4, `az ${a}`);
  const ang = new AngleSmoother(0.5);
  ang.push(359);
  const r = ang.push(1);
  assert.ok(Math.abs(angDiff(r, 0)) < 1.1);
});

test('smoothing converges and filters jitter', () => {
  const sm = new VectorSmoother();
  let last;
  for (let i = 0; i < 200; i++) {
    const jitter = (i % 2 ? 0.8 : -0.8);
    const { f, u } = viewVectors(deviceMatrix(-90 + jitter, 90, 0), 0);
    last = vectorsToView(...Object.values(sm.push(f, u)));
  }
  assert.ok(Math.abs(angDiff(last.az, 90)) < 0.6);
  // a big move is followed within a few samples
  const sm2 = new VectorSmoother();
  const a = viewVectors(deviceMatrix(0, 90, 0), 0);
  const b = viewVectors(deviceMatrix(-60, 90, 0), 0);
  sm2.push(a.f, a.u);
  let v;
  for (let i = 0; i < 6; i++) v = vectorsToView(...Object.values(sm2.push(b.f, b.u)));
  assert.ok(Math.abs(angDiff(v.az, 60)) < 5, `az ${v.az}`);
});

test('magnetic declination is in a sensible range for known places (model is rough, +/-3 deg)', () => {
  const d = new Date('2026-12-14');
  const inRange = (lat, lon, lo, hi) => {
    const v = declination(lat, lon, d);
    assert.ok(v > lo && v < hi, `${lat},${lon}: ${v}`);
  };
  inRange(-34.6, -58.4, -11, -7); // Buenos Aires: about -9
  inRange(-31.4, -64.2, -9, -4); // Cordoba
  inRange(40.7, -74, -14, -8); // New York
  inRange(51.5, -0.1, -1, 4); // London
  inRange(35.7, 139.7, -10, -5); // Tokyo
  inRange(-33.9, 18.4, -28, -22); // Cape Town
});
