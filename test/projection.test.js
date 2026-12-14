import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBasis, viewScale, projectVec, unprojectPoint, planeOnScreen, dot3 } from '../public/js/projection.js';
import { altAzToEnu } from '../public/js/astro.js';

const W = 390;
const H = 844;
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

function proj(basis, k, az, alt) {
  const out = [0, 0];
  const d = projectVec(basis, k, W / 2, H / 2, ...altAzToEnu(alt, az), out);
  return { x: out[0], y: out[1], d };
}

test('view centre projects to the screen centre', () => {
  const b = makeBasis(137, 25, 0);
  const k = viewScale(60, W, H);
  const p = proj(b, k, 137, 25);
  near(p.x, W / 2);
  near(p.y, H / 2);
  near(p.d, 1);
});

test('north view: East is on the right, up is up', () => {
  const k = viewScale(60, W, H);
  const north = makeBasis(0, 20, 0);
  assert.ok(proj(north, k, 10, 20).x > W / 2, 'east of north is right');
  assert.ok(proj(north, k, 0, 30).y < H / 2, 'higher altitude is up on screen');
});

test('looking south in the southern hemisphere puts East on the left', () => {
  const k = viewScale(60, W, H);
  const south = makeBasis(180, 20, 0);
  assert.ok(proj(south, k, 150, 20).x < W / 2, 'east of south is left');
  assert.ok(proj(south, k, 210, 20).x > W / 2, 'west of south is right');
});

test('fov spans the larger screen dimension at the screen edge (stereographic)', () => {
  const fov = 60;
  const k = viewScale(fov, W, H);
  const b = makeBasis(0, 0, 0);
  const p = proj(b, k, 0, fov / 2);
  near(H / 2 - p.y, H / 2, 1e-6); // half the fov lands on the half height
});

test('roll rotates the scene about the centre', () => {
  const k = viewScale(60, W, H);
  const b = makeBasis(0, 0, Math.PI / 2); // screen "up" now points to the East-right of the world up? check consistency
  // zenith direction projects to the horizontal axis of the screen
  const p = proj(b, k, 0, 30);
  assert.ok(Math.abs(p.y - H / 2) < 1e-6, 'zenith-ward object moves to horizontal axis');
  assert.ok(p.x !== W / 2);
});

test('unproject is the inverse of project', () => {
  const b = makeBasis(250, -12, 0.4);
  const k = viewScale(100, W, H);
  const v = altAzToEnu(8, 270);
  const out = [0, 0];
  projectVec(b, k, W / 2, H / 2, v[0], v[1], v[2], out);
  const back = unprojectPoint(b, k, W / 2, H / 2, out[0], out[1]);
  near(back[0], v[0], 1e-9); near(back[1], v[1], 1e-9); near(back[2], v[2], 1e-9);
});

test('horizon circle: points on it lie on the returned circle', () => {
  const b = makeBasis(40, 30, 0);
  const k = viewScale(90, W, H);
  const up = [0, 0, 1];
  const c = planeOnScreen(b, k, W / 2, H / 2, up, 0);
  assert.equal(c.type, 'circle');
  for (const az of [10, 60, 100, 330]) {
    const p = proj(b, k, az, 0);
    if (p.d < -0.5) continue;
    near(Math.hypot(p.x - c.x, p.y - c.y), c.r, 1e-3);
  }
});

test('looking at the horizon the horizon is a line through the centre', () => {
  const b = makeBasis(40, 0, 0);
  const k = viewScale(90, W, H);
  const l = planeOnScreen(b, k, W / 2, H / 2, [0, 0, 1], 0);
  assert.equal(l.type, 'line');
  near(l.y, H / 2, 1e-6);
  near(Math.abs(l.dx), 1, 1e-6);
});

test('altitude circle at +30 deg passes through az-independent points', () => {
  const b = makeBasis(0, 40, 0);
  const k = viewScale(90, W, H);
  const c = planeOnScreen(b, k, W / 2, H / 2, [0, 0, 1], Math.sin(30 * Math.PI / 180));
  assert.equal(c.type, 'circle');
  const p = proj(b, k, 25, 30);
  near(Math.hypot(p.x - c.x, p.y - c.y), c.r, 1e-3);
  assert.ok(dot3(b.f, b.f) > 0.999);
});
