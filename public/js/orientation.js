// Device orientation -> view direction for AR mode.
//
// Frames (W3C DeviceOrientation): device x = right edge of the screen, y = top
// of the screen, z = out of the screen towards the user. Earth frame is ENU
// (x East, y North, z Up). The camera is the BACK camera, so it looks along the
// device's -z axis. Pure math lives at the top (unit tested); the sensor class
// at the bottom touches window events.
import { DEG, RAD, normDeg } from './astro.js';
import { makeBasis } from './projection.js';

// ---------------------------------------------------------------- pure math

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const mmul = (a, b) => {
  const r = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return r;
};
const mvec = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const Rz = (a) => { const c = Math.cos(a); const s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
const Rx = (a) => { const c = Math.cos(a); const s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const Ry = (a) => { const c = Math.cos(a); const s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };

/** Rotation taking device-frame vectors to ENU: Rz(alpha) Rx(beta) Ry(gamma). Angles in degrees. */
export function deviceMatrix(alpha, beta, gamma) {
  return mmul(Rz(alpha * DEG), mmul(Rx(beta * DEG), Ry(gamma * DEG)));
}

/**
 * Camera forward, screen-up and screen-right in ENU for a rotation matrix and
 * the screen rotation angle (0, 90, 180, 270 as in screen.orientation.angle).
 */
export function viewVectors(R, screenAngleDeg = 0) {
  const t = screenAngleDeg * DEG;
  const f = mvec(R, [0, 0, -1]);
  const u = mvec(R, [Math.sin(t), Math.cos(t), 0]);
  const r = mvec(R, [Math.cos(t), -Math.sin(t), 0]);
  return { f, u, r };
}

/** Forward + screen-up (ENU unit vectors) -> {az, alt (deg), roll (rad)} in the sky renderer's convention. */
export function vectorsToView(f, u) {
  const alt = Math.asin(Math.max(-1, Math.min(1, f[2]))) * RAD;
  const h = Math.hypot(f[0], f[1]);
  let az;
  if (h > 1e-5) az = Math.atan2(f[0], f[1]) * RAD;
  else {
    // Looking straight up/down: azimuth is undefined, take it from where the screen top points.
    const head = Math.atan2(u[0], u[1]) * RAD;
    az = f[2] > 0 ? head + 180 : head;
  }
  az = normDeg(az);
  const b = makeBasis(az, alt, 0);
  const roll = Math.atan2(dot(u, b.r), dot(u, b.u));
  return { az, alt, roll };
}

/** Full pipeline: Euler angles (deg) + screen angle -> {az, alt, roll(rad)}. */
export function deviceToView(alpha, beta, gamma, screenAngle = 0) {
  const { f, u } = viewVectors(deviceMatrix(alpha, beta, gamma), screenAngle);
  return vectorsToView(f, u);
}

/** Rotate an ENU vector clockwise (seen from above) by `deg`, i.e. add `deg` to its azimuth. */
export function addAzimuth(v, deg) {
  return mvec(Rz(-deg * DEG), v);
}

/**
 * Heading (deg clockwise from the reference north) the way iOS reports
 * `webkitCompassHeading`: the back-camera direction when the phone is upright,
 * the top edge when it lies flat.
 */
export function iosStyleHeading(f, u) {
  const v = Math.abs(f[2]) < 0.7 ? f : u;
  return normDeg(Math.atan2(v[0], v[1]) * RAD);
}

/**
 * Low-pass filter on unit vectors (no angle wrap-around problems). The gain
 * adapts: small jitter is smoothed hard, big movements follow quickly.
 */
export class VectorSmoother {
  constructor({ minGain = 0.1, maxGain = 0.85, gainPerDeg = 0.025 } = {}) {
    Object.assign(this, { minGain, maxGain, gainPerDeg });
    this.f = null;
    this.u = null;
  }
  reset() { this.f = null; this.u = null; }
  push(f, u) {
    f = norm(f);
    if (!this.f) { this.f = f; this.u = norm(u); return { f: this.f, u: this.u }; }
    const ang = Math.acos(Math.max(-1, Math.min(1, dot(this.f, f)))) * RAD;
    const g = Math.min(this.maxGain, this.minGain + this.gainPerDeg * ang);
    this.f = norm(this.f.map((x, i) => x + (f[i] - x) * g));
    const un = norm(u);
    let nu = this.u.map((x, i) => x + (un[i] - x) * g);
    // keep up perpendicular to forward
    const d = dot(nu, this.f);
    nu = norm(nu.map((x, i) => x - d * this.f[i]));
    this.u = nu;
    return { f: this.f, u: this.u };
  }
}

/** Circular smoothing of an angle (deg) via unit vectors. */
export class AngleSmoother {
  constructor(gain = 0.08) { this.gain = gain; this.x = null; this.y = null; }
  push(deg) {
    const x = Math.cos(deg * DEG);
    const y = Math.sin(deg * DEG);
    if (this.x === null) { this.x = x; this.y = y; } else {
      this.x += (x - this.x) * this.gain;
      this.y += (y - this.y) * this.gain;
    }
    return normDeg(Math.atan2(this.y, this.x) * RAD);
  }
}

// ---------------------------------------------------------------- sensor wrapper

export const screenAngle = () => {
  if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
  return typeof window !== 'undefined' && typeof window.orientation === 'number' ? (window.orientation + 360) % 360 : 0;
};

export function sensorSupport() {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return { ok: false, reason: 'no-api' };
  if (!window.isSecureContext) return { ok: false, reason: 'insecure' };
  return { ok: true };
}

/**
 * Emits ENU attitude samples. `onSample({f, u, compass})` where compass is
 * 'absolute' (Android, magnetic north), 'ios' (webkitCompassHeading, magnetic
 * north) or 'relative' (no compass: heading is arbitrary).
 */
export class OrientationSensor {
  constructor(onSample) {
    this.onSample = onSample;
    this.compass = null;
    this.running = false;
    this.lastEvent = 0;
    this.yawOffset = new AngleSmoother(0.05); // iOS: arbitrary frame -> magnetic north
    this._abs = (e) => this._handle(e, true);
    this._rel = (e) => this._handle(e, false);
  }

  /** iOS 13+ needs a permission call made synchronously inside a tap handler. */
  static requestPermission() {
    const D = window.DeviceOrientationEvent;
    if (D && typeof D.requestPermission === 'function') return D.requestPermission();
    return Promise.resolve('granted');
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.compass = null;
    this.yawOffset = new AngleSmoother(0.05);
    window.addEventListener('deviceorientationabsolute', this._abs, true);
    window.addEventListener('deviceorientation', this._rel, true);
  }

  stop() {
    this.running = false;
    window.removeEventListener('deviceorientationabsolute', this._abs, true);
    window.removeEventListener('deviceorientation', this._rel, true);
  }

  _handle(e, absoluteEvent) {
    if (!this.running || e.alpha === null || e.beta === null || e.gamma === null) return;
    if (!absoluteEvent && this.compass === 'absolute') return; // prefer the absolute stream once seen
    this.lastEvent = performance.now();
    let alpha = e.alpha;
    let mode;
    const R0 = deviceMatrix(e.alpha, e.beta, e.gamma);
    const sa = screenAngle();
    let { f, u } = viewVectors(R0, sa);
    if (absoluteEvent || e.absolute === true) mode = 'absolute';
    else if (typeof e.webkitCompassHeading === 'number' && !Number.isNaN(e.webkitCompassHeading)) {
      mode = 'ios';
      // Align the arbitrary iOS frame to magnetic north using the compass reading.
      const own = iosStyleHeading(...[viewVectors(R0, 0).f, viewVectors(R0, 0).u]);
      const off = this.yawOffset.push(normDeg(e.webkitCompassHeading - own));
      f = addAzimuth(f, off);
      u = addAzimuth(u, off);
    } else mode = 'relative';
    this.compass = mode;
    this.onSample({ f, u, compass: mode, alpha });
  }
}
