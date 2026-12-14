// Canvas sky renderer: stereographic projection, stars, constellations, Milky Way,
// Sun/Moon/planets, ground and horizon, selection reticle and the find-arrow.
// Also owns pan / pinch / wheel / tap interaction. All drawing is in CSS pixels
// (the context is pre-scaled by devicePixelRatio).
import {
  DEG, RAD, j2000ToEnuMatrix, apply3, enuToAltAz, altAzToEnu, allBodies, angDiff, normDeg,
} from './astro.js';
import { makeBasis, viewScale, projectVec, planeOnScreen, dot3, unprojectPoint } from './projection.js';
import { bucketColor, COLOR_BUCKETS, FEATURED_CONSTELLATIONS } from './catalog.js';
import { createLabelPlacer } from './labels.js';

export const FOV_MIN = 20;
export const FOV_MAX = 140;

/** Faintest magnitude visible given the Sun's altitude (twilight), capped by the user's limit. */
export function effectiveLimit(limitMag, sunAlt) {
  const table = [[-18, 99], [-12, 5.0], [-6, 3.0], [-3, 1.0], [0, -1.5], [6, -4]];
  let cap;
  if (sunAlt <= table[0][0]) cap = table[0][1];
  else if (sunAlt >= table[table.length - 1][0]) cap = table[table.length - 1][1];
  else {
    for (let i = 1; i < table.length; i++) {
      if (sunAlt <= table[i][0]) {
        const [a0, v0] = table[i - 1];
        const [a1, v1] = table[i];
        cap = v0 + ((v1 - v0) * (sunAlt - a0)) / (a1 - a0);
        break;
      }
    }
  }
  return Math.min(limitMag, cap);
}

const SKY_STOPS = [
  // sunAlt, top rgb, bottom (horizon) rgb
  [-18, [3, 6, 16], [9, 17, 36]],
  [-12, [6, 12, 30], [26, 38, 74]],
  [-6, [14, 26, 58], [82, 78, 112]],
  [-1, [38, 66, 118], [196, 130, 104]],
  [6, [70, 120, 196], [168, 196, 226]],
];
function skyColors(sunAlt) {
  const s = SKY_STOPS;
  if (sunAlt <= s[0][0]) return [s[0][1], s[0][2]];
  if (sunAlt >= s[s.length - 1][0]) return [s[s.length - 1][1], s[s.length - 1][2]];
  for (let i = 1; i < s.length; i++) {
    if (sunAlt <= s[i][0]) {
      const t = (sunAlt - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
      const mix = (a, b) => a.map((v, k) => Math.round(v + (b[k] - v) * t));
      return [mix(s[i - 1][1], s[i][1]), mix(s[i - 1][2], s[i][2])];
    }
  }
  return [s[0][1], s[0][2]];
}
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

const CARDINALS = [
  ['N', 0], ['NE', 45], ['E', 90], ['SE', 135], ['S', 180], ['SO', 225], ['O', 270], ['NO', 315],
];

export class Sky {
  constructor(canvas, catalog, { settings = {} } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.catalog = catalog;
    this.settings = settings;
    this.view = { az: 180, alt: 35, roll: 0, fov: 100 };
    this.width = 300;
    this.height = 300;
    this.dpr = 1;
    this.layers = [];
    this.selection = null; // descriptor
    this.insets = { top: 84, bottom: 128 };
    this.arActive = false;
    this.live = true; // set by the app; layers with `animated: true` redraw continuously while live
    this.onTap = null;
    this.onViewChange = null;
    this.onArDrag = null; // (dxPx, dyPx) while AR is on: lets the AR layer fine-tune heading
    this.stats = { frames: 0, starsDrawn: 0, starsShown: 0 };
    this.placer = createLabelPlacer(3);
    this._queue = [];
    this._widths = new Map();

    const n = catalog.count;
    this.enu = new Float32Array(n * 3);
    this.lineEnu = catalog.lines.map((l) => new Float32Array(l.pts.length));
    this.mwEnu = catalog.mw.map((rings) => rings.map((p) => new Float32Array(p.length)));
    this.conLabelEnu = new Map();
    this.dsoEnu = catalog.dso.map(() => [0, 0, 0]);
    this.poleEnu = [[0, 0, 1], [0, 0, -1]];
    this.bodies = [];
    this.bodyEnu = [];
    this.sunAlt = -30;
    this.date = new Date();
    this.lat = -34.6;
    this.lon = -58.4;
    this.palette = Array.from({ length: COLOR_BUCKETS }, (_, i) => rgb(bucketColor(i)));
    this.glow = new Array(COLOR_BUCKETS);
    this._tmp = [0, 0];
    this._dirty = true;
    this._raf = 0;
    this._tween = null;
    this._pointers = new Map();
    this._tapInfo = null;
    this.mqReduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    this._attachControls();
    this.resize();
    this.update(this.date, this.lat, this.lon);
  }

  // ------------------------------------------------------------ model

  /** Recompute every position for a date and observer. Call when time or place changes. */
  update(date, lat, lon) {
    this.date = date;
    this.lat = lat;
    this.lon = lon;
    const m = j2000ToEnuMatrix(date, lat, lon);
    this.matrix = m;
    const { vec } = this.catalog;
    const enu = this.enu;
    for (let i = 0, n = this.catalog.count; i < n; i++) {
      const x = vec[i * 3];
      const y = vec[i * 3 + 1];
      const z = vec[i * 3 + 2];
      enu[i * 3] = m[0] * x + m[1] * y + m[2] * z;
      enu[i * 3 + 1] = m[3] * x + m[4] * y + m[5] * z;
      enu[i * 3 + 2] = m[6] * x + m[7] * y + m[8] * z;
    }
    const xf = (src, dst) => {
      for (let i = 0; i < src.length; i += 3) {
        const x = src[i];
        const y = src[i + 1];
        const z = src[i + 2];
        dst[i] = m[0] * x + m[1] * y + m[2] * z;
        dst[i + 1] = m[3] * x + m[4] * y + m[5] * z;
        dst[i + 2] = m[6] * x + m[7] * y + m[8] * z;
      }
    };
    this.catalog.lines.forEach((l, i) => xf(l.pts, this.lineEnu[i]));
    this.catalog.mw.forEach((rings, i) => rings.forEach((p, j) => xf(p, this.mwEnu[i][j])));
    for (const [id, c] of this.catalog.constellations) this.conLabelEnu.set(id, apply3(m, c.vec));
    this.catalog.dso.forEach((o, i) => { this.dsoEnu[i] = apply3(m, o.vec); });
    this.poleEnu = [apply3(m, [0, 0, 1]), apply3(m, [0, 0, -1])];
    this.bodies = allBodies(date, lat, lon);
    this.bodyEnu = this.bodies.map((b) => altAzToEnu(b.alt, b.az));
    this.sunAlt = this.bodies[0].alt;
    this.requestDraw();
  }

  /** Effective faintest magnitude right now. */
  get limit() {
    const lim = this.settings.limitMag ?? 6;
    return this.settings.realisticSky === false ? lim : effectiveLimit(lim, this.sunAlt);
  }

  /** Current alt/az of a descriptor, or null if unknown. */
  locate(desc) {
    if (!desc) return null;
    if (typeof desc.locate === 'function') return desc.locate();
    const c = this.catalog;
    switch (desc.type) {
      case 'star': {
        const i = desc.index ?? c.hipIndex.get(desc.hip);
        return i === undefined ? null : enuToAltAz(this.enu[i * 3], this.enu[i * 3 + 1], this.enu[i * 3 + 2]);
      }
      case 'sun': case 'moon': case 'planet': {
        const b = this.bodies.find((x) => x.id === desc.id);
        return b ? { alt: b.alt, az: b.az } : null;
      }
      case 'constellation': {
        const v = this.conLabelEnu.get(desc.id);
        return v ? enuToAltAz(...v) : null;
      }
      case 'dso': {
        const i = c.dso.findIndex((o) => o.id === desc.id);
        return i < 0 ? null : enuToAltAz(...this.dsoEnu[i]);
      }
      case 'pole': return enuToAltAz(...this.poleEnu[desc.id === 'polo-sur' ? 1 : 0]);
      default:
        return Number.isFinite(desc.alt) && Number.isFinite(desc.az) ? { alt: desc.alt, az: desc.az } : null;
    }
  }

  /** Turn a search-result ref ({type, id|index}) into a full descriptor with alt/az. */
  describe(ref) {
    const c = this.catalog;
    let d;
    switch (ref.type) {
      case 'star': d = c.starDescriptor(ref.index); break;
      case 'sun': case 'moon': case 'planet': {
        const b = this.bodies.find((x) => x.id === ref.id);
        if (!b) return null;
        d = { ...b };
        break;
      }
      case 'constellation': {
        const k = c.constellations.get(ref.id);
        d = { type: 'constellation', id: k.id, name: k.es, latin: k.la, genitive: k.gen, constellation: k.id, constellationName: k.es, ra: k.ra, dec: k.dec };
        break;
      }
      case 'dso': {
        const o = c.dso.find((x) => x.id === ref.id);
        d = { type: 'dso', id: o.id, name: o.name, kind: o.kind, mag: o.mag, ra: o.ra, dec: o.dec, size: o.size };
        break;
      }
      case 'pole': {
        const p = c.poles.find((x) => x.id === ref.id);
        d = { type: 'pole', id: p.id, name: p.name, ra: p.ra, dec: p.dec };
        break;
      }
      default: return null;
    }
    const h = this.locate(d);
    if (h) { d.alt = h.alt; d.az = h.az; }
    return d;
  }

  // ------------------------------------------------------------ layers

  /** Add an extra layer: {id, order?, draw(ctx, view, project), hitTest?(x, y, view, project), }. Returns remover. */
  addLayer(layer) {
    const l = { order: 50, ...layer };
    this.layers = this.layers.filter((x) => x.id !== l.id).concat(l).sort((a, b) => a.order - b.order);
    this.requestDraw();
    return () => {
      this.layers = this.layers.filter((x) => x !== l);
      this.requestDraw();
    };
  }

  // ------------------------------------------------------------ view

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === this.width && h === this.height && dpr === this.dpr && this.canvas.width) return;
    this.width = w;
    this.height = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.requestDraw();
  }

  /** Set (part of) the view. Does not clamp roll; clamps alt and fov. */
  setView(p, { silent = false } = {}) {
    const v = this.view;
    if (p.az !== undefined) v.az = normDeg(p.az);
    if (p.alt !== undefined) v.alt = Math.max(-90, Math.min(90, p.alt));
    if (p.roll !== undefined) v.roll = p.roll;
    if (p.fov !== undefined) v.fov = Math.max(FOV_MIN, Math.min(FOV_MAX, p.fov));
    this.requestDraw();
    if (!silent && this.onViewChange) this.onViewChange(v);
  }

  /** Smoothly move the view to az/alt (shortest path). */
  animateTo(az, alt, { fov, ms = 600 } = {}) {
    const v = this.view;
    if (this.mqReduced) { this.setView({ az, alt, fov }); return; }
    this._tween = {
      t0: performance.now(), ms, az0: v.az, dAz: angDiff(v.az, az), alt0: v.alt, dAlt: alt - v.alt,
      fov0: v.fov, dFov: fov === undefined ? 0 : fov - v.fov,
    };
    this.requestDraw();
  }

  /** Screen position of an ENU direction: {x, y, d} (d = cos angle from view centre). */
  screenOfEnu(e, n, u) {
    const out = [0, 0];
    const d = projectVec(this.basis, this.k, this.width / 2, this.height / 2, e, n, u, out);
    return { x: out[0], y: out[1], d };
  }

  screenOfDescriptor(desc) {
    const h = this.locate(desc);
    if (!h) return null;
    this._frame();
    return this.screenOfEnu(...altAzToEnu(h.alt, h.az));
  }

  /** Direction (az, alt) under a screen point. */
  altAzAt(x, y) {
    this._frame();
    const v = unprojectPoint(this.basis, this.k, this.width / 2, this.height / 2, x, y);
    return enuToAltAz(...v);
  }

  _frame() {
    const v = this.view;
    this.basis = makeBasis(v.az, v.alt, v.roll);
    this.k = viewScale(v.fov, this.width, this.height);
  }

  // ------------------------------------------------------------ rendering

  requestDraw() {
    this._dirty = true;
    if (!this._raf) this._raf = requestAnimationFrame((t) => this._loop(t));
  }

  _loop(now) {
    this._raf = 0;
    let animating = false;
    if (this._tween) {
      const tw = this._tween;
      const t = Math.min(1, (now - tw.t0) / tw.ms);
      const e = 1 - (1 - t) ** 3;
      this.setView({ az: tw.az0 + tw.dAz * e, alt: tw.alt0 + tw.dAlt * e, fov: tw.fov0 + tw.dFov * e });
      if (t >= 1) this._tween = null;
      else animating = true;
    }
    this._dirty = false;
    this.draw(now);
    if (this._pulse) animating = true;
    if (this.live && this.layers.some((l) => l.animated)) animating = true;
    if (animating || this._dirty) this._raf = requestAnimationFrame((t) => this._loop(t));
  }

  draw(now = performance.now()) {
    const ctx = this.ctx;
    const { width: W, height: H, dpr } = this;
    this._frame();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    const s = this.settings;
    const view = this._viewObject();
    const project = this._projector();
    this._queue.length = 0;
    this.placer.reset();

    this._drawBackground(ctx, W, H);
    if (s.showMilkyWay !== false) this._drawMilkyWay(ctx);
    if (s.showGrid) this._drawGrid(ctx, W, H);
    if (s.showConstellations !== false) this._drawConstellations(ctx);
    const stars = this._drawStars(ctx, W, H);
    this._drawDeepSky(ctx);
    for (const layer of this.layers) if (layer.order < 60) this._safe(layer, ctx, view, project);
    this._drawBodies(ctx);
    for (const layer of this.layers) if (layer.order >= 60 && layer.order < 80) this._safe(layer, ctx, view, project);
    this._drawGround(ctx, W, H);
    this._drawPoles(ctx);
    this._drawCardinals(ctx);
    for (const layer of this.layers) if (layer.order >= 80) this._safe(layer, ctx, view, project);
    if (s.showStarNames !== false) this._drawStarNames(ctx, W, H, stars);
    this._flushLabels(ctx);
    this._drawSelection(ctx, W, H, now);
    this.stats.frames++;
  }

  /** Queue a text label; every label is placed by priority in _flushLabels so none overlap. */
  _label(text, x, y, prio, font, fill, align = 'left') {
    this._queue.push({ text, x, y, prio, font, fill, align });
  }

  _flushLabels(ctx) {
    const queue = this._queue.sort((a, b) => b.prio - a.prio);
    ctx.save();
    ctx.textBaseline = 'middle';
    for (const l of queue) {
      ctx.font = l.font;
      const key = `${l.font}|${l.text}`;
      let w = this._widths.get(key);
      if (w === undefined) {
        w = ctx.measureText(l.text).width;
        if (this._widths.size > 600) this._widths.clear();
        this._widths.set(key, w);
      }
      const x0 = l.align === 'center' ? l.x - w / 2 : l.x;
      if (x0 < 2 || x0 + w > this.width - 2) continue; // never draw a name cut by the screen edge
      if (!this.placer.tryPlace(x0, l.y - 8, x0 + w, l.y + 8)) continue;
      ctx.textAlign = l.align;
      ctx.fillStyle = l.fill;
      ctx.fillText(l.text, l.x, l.y);
    }
    ctx.restore();
  }

  _safe(layer, ctx, view, project) {
    try {
      ctx.save();
      layer.draw(ctx, view, project);
    } catch (err) {
      if (!layer._warned) { layer._warned = true; console.error(`layer ${layer.id} failed:`, err); }
    } finally {
      ctx.restore();
    }
  }

  _viewObject() {
    const v = this.view;
    return {
      az: v.az, alt: v.alt, roll: v.roll, fov: v.fov,
      width: this.width, height: this.height, dpr: this.dpr,
      k: this.k, pxPerDeg: this.k * DEG, basis: this.basis,
      date: this.date, lat: this.lat, lon: this.lon,
      sunAlt: this.sunAlt, limitMag: this.limit, settings: this.settings,
    };
  }

  /** project(az, alt) -> [x, y] | null; also .enu(e,n,u) and .radec(raDeg, decDeg). */
  _projector() {
    const cx = this.width / 2;
    const cy = this.height / 2;
    const basis = this.basis;
    const k = this.k;
    const out = [0, 0];
    const enu = (e, n, u) => {
      const d = projectVec(basis, k, cx, cy, e, n, u, out);
      return d > -0.05 ? [out[0], out[1]] : null;
    };
    const project = (az, alt) => enu(...altAzToEnu(alt, az));
    project.enu = enu;
    project.radec = (ra, dec) => {
      const m = this.matrix;
      const x = Math.cos(dec * DEG) * Math.cos(ra * DEG);
      const y = Math.cos(dec * DEG) * Math.sin(ra * DEG);
      const z = Math.sin(dec * DEG);
      return enu(m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z);
    };
    return project;
  }

  _drawBackground(ctx, W, H) {
    const [top, bottom] = skyColors(this.sunAlt);
    // Gradient axis follows the world "up" direction as seen on screen (works with AR roll).
    const b = this.basis;
    const zr = b.r[2];
    const zu = b.u[2];
    const len = Math.hypot(zr, zu);
    let ax = 0;
    let ay = -1;
    if (len > 0.05) { ax = zr / len; ay = -zu / len; }
    const half = Math.hypot(W, H) / 2;
    const g = ctx.createLinearGradient(W / 2 + ax * half, H / 2 + ay * half, W / 2 - ax * half, H / 2 - ay * half);
    g.addColorStop(0, rgb(top));
    g.addColorStop(1, rgb(bottom));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  _nightFactor() {
    return Math.max(0, Math.min(1, (-this.sunAlt - 6) / 12));
  }

  _drawMilkyWay(ctx) {
    const nf = this.settings.realisticSky === false ? 1 : this._nightFactor();
    if (nf <= 0.02) return;
    const { basis, k } = this;
    const cx = this.width / 2;
    const cy = this.height / 2;
    const out = this._tmp;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const lim = this.settings.limitMag ?? 6;
    const dark = Math.max(0.35, Math.min(1.25, (lim - 3.5) / 2.5)); // dark sky shows more Milky Way
    for (let lvl = 0; lvl < this.mwEnu.length; lvl++) {
      ctx.beginPath();
      for (const p of this.mwEnu[lvl]) {
        for (let i = 0; i < p.length; i += 3) {
          projectVec(basis, k, cx, cy, p[i], p[i + 1], p[i + 2], out, -0.9);
          if (i === 0) ctx.moveTo(out[0], out[1]); else ctx.lineTo(out[0], out[1]);
        }
        ctx.closePath();
      }
      ctx.fillStyle = `rgba(150,170,225,${0.045 * nf * dark})`;
      ctx.fill('evenodd');
    }
    ctx.restore();
  }

  _drawGrid(ctx, W, H) {
    const { basis, k } = this;
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(120,150,210,0.22)';
    const strokePlane = (n, c) => {
      const p = planeOnScreen(basis, k, W / 2, H / 2, n, c);
      if (!p) return;
      ctx.beginPath();
      if (p.type === 'circle') ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      else { ctx.moveTo(p.x - p.dx * 1e4, p.y - p.dy * 1e4); ctx.lineTo(p.x + p.dx * 1e4, p.y + p.dy * 1e4); }
      ctx.stroke();
    };
    for (const alt of [-60, -30, 30, 60]) strokePlane([0, 0, 1], Math.sin(alt * DEG));
    for (let az = 0; az < 180; az += 30) strokePlane([Math.cos(az * DEG), -Math.sin(az * DEG), 0], 0);
    ctx.restore();
  }

  _drawConstellations(ctx) {
    const { basis, k, width: W, height: H } = this;
    const cx = W / 2;
    const cy = H / 2;
    const out = this._tmp;
    const sel = this.selection?.type === 'constellation' ? this.selection.id : null;
    const lines = this.catalog.lines;
    ctx.save();
    ctx.lineWidth = 1;
    for (const pass of [0, 1]) {
      ctx.beginPath();
      ctx.strokeStyle = pass ? 'rgba(255,196,110,0.8)' : 'rgba(110,150,225,0.38)';
      if (pass) ctx.lineWidth = 1.6;
      let any = false;
      for (let li = 0; li < lines.length; li++) {
        if ((lines[li].id === sel) !== Boolean(pass)) continue;
        const p = this.lineEnu[li];
        let prevOk = false;
        for (let i = 0; i < p.length; i += 3) {
          const d = projectVec(basis, k, cx, cy, p[i], p[i + 1], p[i + 2], out);
          const ok = d > 0.05;
          if (ok) {
            if (prevOk) ctx.lineTo(out[0], out[1]); else ctx.moveTo(out[0], out[1]);
            any = true;
          }
          prevOk = ok;
        }
      }
      if (any) ctx.stroke();
    }
    // Names: fewer when zoomed out (only the well-known figures), and collisions are resolved later.
    const fov = this.view.fov;
    const alpha = Math.max(0.35, Math.min(0.85, 1.1 - fov / 160));
    const onlyFeatured = fov >= 95;
    let shown = 0;
    for (const [id, c] of this.catalog.constellations) {
      const featured = FEATURED_CONSTELLATIONS.has(id);
      if (id !== sel && onlyFeatured && !featured) continue;
      const v = this.conLabelEnu.get(id);
      const d = projectVec(basis, k, cx, cy, v[0], v[1], v[2], out);
      if (d < 0.1 || out[0] < -40 || out[0] > W + 40 || out[1] < -20 || out[1] > H + 20) continue;
      if (onlyFeatured && id !== sel && ++shown > 12) continue;
      this._label(c.es.toUpperCase(), out[0], out[1], id === sel ? 90 : featured ? 45 : 30, '600 11px system-ui, sans-serif', id === sel ? 'rgba(255,205,130,0.95)' : `rgba(150,180,240,${alpha})`, 'center');
    }
    ctx.restore();
  }

  _glowSprite(bucket) {
    let s = this.glow[bucket];
    if (s) return s;
    s = document.createElement('canvas');
    s.width = s.height = 64;
    const g = s.getContext('2d');
    const c = bucketColor(bucket);
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, rgb(c, 0.85));
    gr.addColorStop(0.25, rgb(c, 0.28));
    gr.addColorStop(1, rgb(c, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    this.glow[bucket] = s;
    return s;
  }

  /** Draws stars; returns the list of indices drawn (for naming). */
  _drawStars(ctx, W, H) {
    const { catalog, basis, k } = this;
    const { mag, bucket } = catalog;
    const enu = this.enu;
    const lim = this.limit;
    const out = this._tmp;
    const cx = W / 2;
    const cy = H / 2;
    const sizeScale = Math.max(0.8, Math.min(1.4, 1 + (80 - this.view.fov) / 160));
    const drawn = [];
    let shown = 0;
    let lastBucket = -1;
    for (let i = 0, n = catalog.count; i < n; i++) {
      const m = mag[i];
      if (m > lim) break;
      const d = projectVec(basis, k, cx, cy, enu[i * 3], enu[i * 3 + 1], enu[i * 3 + 2], out);
      const x = out[0];
      const y = out[1];
      if (d < 0.05 || x < -10 || x > W + 10 || y < -10 || y > H + 10) continue;
      // Radius grows steeply with brightness (the brightest dominate) while the faintest star
      // allowed by the limit stays a clear, tappable dot (never below ~1.1 px).
      const r = (0.9 + 0.42 * (Math.max(0.1, 6.5 - m) ** 1.2)) * sizeScale;
      const a = Math.max(0.6, Math.min(1, 0.6 + 0.25 * (lim - m)));
      const b = bucket[i];
      if (b !== lastBucket) { ctx.fillStyle = this.palette[b]; lastBucket = b; }
      shown++;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1.1, r), 0, 6.2832);
      ctx.fill();
      if (m < 2.3) {
        const g = r * 5;
        ctx.globalAlpha = Math.min(1, 0.55 + (2.3 - m) * 0.15);
        ctx.drawImage(this._glowSprite(b), x - g, y - g, g * 2, g * 2);
      }
      if (m < 5) drawn.push(i, x, y);
    }
    ctx.globalAlpha = 1;
    this.stats.starsDrawn = drawn.length / 3;
    this.stats.starsShown = shown;
    return drawn;
  }

  _drawStarNames(ctx, W, H, drawn) {
    const c = this.catalog;
    const fov = this.view.fov;
    const nameLimit = Math.max(1.6, Math.min(5.2, 2.3 + (90 - fov) / 18));
    const desigLimit = fov < 45 ? 4.4 : -9;
    let count = 0;
    for (let j = 0; j < drawn.length && count < 70; j += 3) {
      const i = drawn[j];
      const m = c.mag[i];
      const proper = c.hasProperName(i);
      if (proper ? m > nameLimit : m > desigLimit) continue;
      const x = drawn[j + 1];
      const y = drawn[j + 2];
      if (y < this.insets.top - 30 || y > H - this.insets.bottom + 20) continue;
      const label = c.labelName(i);
      if (!label) continue;
      const r = 3 + Math.max(0, 3 - m) * 1.4;
      this._label(label, x + r + 2, y - 1, (proper ? 80 : 40) - 4 * m, '12px system-ui, sans-serif', proper ? 'rgba(215,225,250,0.88)' : 'rgba(170,185,225,0.7)');
      count++;
    }
  }

  _drawDeepSky(ctx) {
    const { basis, k, width: W, height: H } = this;
    const out = this._tmp;
    const fov = this.view.fov;
    const nf = this.settings.realisticSky === false ? 1 : this._nightFactor();
    if (nf <= 0.02) return;
    ctx.save();
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    this.catalog.dso.forEach((o, i) => {
      const v = this.dsoEnu[i];
      const d = projectVec(basis, k, W / 2, H / 2, v[0], v[1], v[2], out);
      if (d < 0.1) return;
      const [x, y] = out;
      if (x < -60 || x > W + 60 || y < -60 || y > H + 60) return;
      const r = Math.max(5, o.size * k * DEG * 1.1);
      if (o.kind === 'galaxy' || o.kind === 'nebula' || o.kind === 'dark') {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        const dark = o.kind === 'dark';
        g.addColorStop(0, dark ? 'rgba(0,0,0,0.55)' : o.kind === 'nebula' ? 'rgba(255,150,170,0.45)' : 'rgba(205,220,255,0.38)');
        g.addColorStop(1, dark ? 'rgba(0,0,0,0)' : 'rgba(205,220,255,0)');
        ctx.fillStyle = g;
        ctx.globalAlpha = nf;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      } else {
        ctx.globalAlpha = nf;
        ctx.strokeStyle = 'rgba(190,210,255,0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(4, r * 0.5), 0, 6.2832);
        ctx.stroke();
      }
      if (fov < 110) this._label(o.short, x + Math.max(6, r * 0.55), y, 55, '11px system-ui, sans-serif', 'rgba(190,205,240,0.85)');
    });
    ctx.restore();
  }

  _drawBodies(ctx) {
    const { basis, k, width: W, height: H } = this;
    const out = this._tmp;
    const lim = this.limit;
    const pxPerDeg = k * DEG;
    const sun = this.bodies[0];
    ctx.save();
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    this.bodies.forEach((b, i) => {
      const v = this.bodyEnu[i];
      const d = projectVec(basis, k, W / 2, H / 2, v[0], v[1], v[2], out);
      if (d < 0.05) return;
      const [x, y] = out;
      if (x < -60 || x > W + 60 || y < -60 || y > H + 60) return;
      if (b.type === 'planet') {
        if (this.settings.showPlanets === false) return;
        if (b.mag > lim + 0.4) return;
        const r = Math.max(2.6, Math.min(7, 3.3 - 0.55 * b.mag));
        const gr = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
        gr.addColorStop(0, 'rgba(255,255,255,0.35)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 6.2832);
        ctx.fill();
        this._label(b.name, x + r + 4, y, 100, '12px system-ui, sans-serif', 'rgba(255,238,205,0.95)');
      } else if (b.type === 'sun') {
        const r = Math.max(8, 0.27 * pxPerDeg);
        const gr = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 5);
        gr.addColorStop(0, 'rgba(255,225,140,0.75)');
        gr.addColorStop(1, 'rgba(255,200,100,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
        ctx.fillStyle = '#ffe9a8';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 6.2832);
        ctx.fill();
        this._label('Sol', x + r + 5, y, 100, '12px system-ui, sans-serif', 'rgba(255,238,205,0.95)');
      } else {
        this._drawMoon(ctx, b, x, y, Math.max(9, 0.27 * pxPerDeg), sun, v);
        this._label('Luna', x + Math.max(9, 0.27 * pxPerDeg) + 5, y, 100, '12px system-ui, sans-serif', 'rgba(235,235,225,0.95)');
      }
    });
    ctx.restore();
  }

  _drawMoon(ctx, moon, x, y, r, sun, mv) {
    // Direction towards the Sun on screen sets the orientation of the lit limb.
    const sv = this.bodyEnu[0];
    const dotm = dot3(sv, mv);
    const perp = [sv[0] - dotm * mv[0], sv[1] - dotm * mv[1], sv[2] - dotm * mv[2]];
    const sx = dot3(perp, this.basis.r);
    const sy = dot3(perp, this.basis.u);
    const ang = Math.atan2(-sy, sx);
    const gl = ctx.createRadialGradient(x, y, r * 0.8, x, y, r * 3);
    gl.addColorStop(0, `rgba(220,225,240,${0.18 + 0.3 * moon.fraction})`);
    gl.addColorStop(1, 'rgba(220,225,240,0)');
    ctx.fillStyle = gl;
    ctx.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(70,76,92,0.9)'; // earthshine side
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 6.2832);
    ctx.fill();
    const i = moon.phaseAngle * DEG;
    const ci = Math.cos(i);
    ctx.fillStyle = '#f0eee2';
    ctx.beginPath();
    ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
    const a = Math.abs(ci) * r;
    if (ci >= 0) ctx.ellipse(0, 0, Math.max(0.01, a), r, 0, Math.PI / 2, (3 * Math.PI) / 2, false);
    else ctx.ellipse(0, 0, Math.max(0.01, a), r, 0, Math.PI / 2, -Math.PI / 2, true);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawGround(ctx, W, H) {
    if (this.settings.showGround === false) return;
    const { basis, k } = this;
    const up = [0, 0, 1];
    const p = planeOnScreen(basis, k, W / 2, H / 2, up, 0);
    ctx.save();
    ctx.fillStyle = 'rgba(3,5,10,0.8)';
    const nd = dot3(up, basis.f);
    if (!p) {
      if (nd < 0) ctx.fillRect(0, 0, W, H);
      ctx.restore();
      return;
    }
    ctx.beginPath();
    if (p.type === 'circle') {
      // Nadir lies inside the image circle unless looking (almost) straight up.
      const nx = dot3(up, basis.r);
      const ny = dot3(up, basis.u);
      const inside = nd < 0.9999 && Math.hypot((2 * -nx) / (1 - nd) - (p.x - W / 2) / k, (2 * -ny) / (1 - nd) + (p.y - H / 2) / k) < p.r / k;
      if (inside) ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      else { ctx.rect(-5, -5, W + 10, H + 10); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); }
      ctx.fill(inside ? 'nonzero' : 'evenodd');
      ctx.strokeStyle = 'rgba(150,180,230,0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const nx = dot3(up, basis.r);
      const ny = -dot3(up, basis.u); // canvas y is flipped
      const len = Math.hypot(nx, ny) || 1;
      const L = 1e4;
      const ox = (nx / len) * L;
      const oy = (ny / len) * L;
      ctx.moveTo(p.x - p.dx * L, p.y - p.dy * L);
      ctx.lineTo(p.x + p.dx * L, p.y + p.dy * L);
      ctx.lineTo(p.x + p.dx * L - ox, p.y + p.dy * L - oy);
      ctx.lineTo(p.x - p.dx * L - ox, p.y - p.dy * L - oy);
      ctx.closePath();
      // Ground is where up.v < 0, i.e. opposite to the projected "up" normal.
      ctx.fill();
      ctx.strokeStyle = 'rgba(150,180,230,0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x - p.dx * L, p.y - p.dy * L);
      ctx.lineTo(p.x + p.dx * L, p.y + p.dy * L);
      ctx.stroke();
    }
    // Friendly note, drawn where the ground is visible
    const pt = this.screenOfEnu(...altAzToEnu(-25, this.view.az));
    if (pt.d > 0.3 && pt.y > this.insets.top + 20 && pt.y < H - this.insets.bottom - 10) {
      ctx.fillStyle = 'rgba(150,170,210,0.55)';
      ctx.font = 'italic 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('bajo el horizonte', pt.x, pt.y);
    }
    ctx.restore();
  }

  _drawCardinals(ctx) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [label, az] of CARDINALS) {
      const [e, n, u] = altAzToEnu(2.2, az);
      const p = this.screenOfEnu(e, n, u);
      if (p.d < 0.1 || p.x < -20 || p.x > this.width + 20 || p.y < -20 || p.y > this.height + 20) continue;
      const major = label.length === 1;
      ctx.font = `${major ? '700 15px' : '600 11px'} system-ui, sans-serif`;
      ctx.fillStyle = major ? (label === 'S' ? '#ffcf8b' : '#e3e9fb') : 'rgba(180,195,230,0.8)';
      ctx.fillText(label, p.x, p.y);
      const hw = label.length * 5 + 4;
      this.placer.block(p.x - hw, p.y - 9, p.x + hw, p.y + 9);
    }
    ctx.restore();
  }

  _drawPoles(ctx) {
    ctx.save();
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const names = ['Polo norte celeste', 'Polo sur celeste'];
    this.poleEnu.forEach((v, i) => {
      const p = this.screenOfEnu(...v);
      if (p.d < 0.1 || p.x < -20 || p.x > this.width + 20 || p.y < -20 || p.y > this.height + 20) return;
      ctx.strokeStyle = 'rgba(255,200,120,0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, 6.2832);
      ctx.moveTo(p.x - 9, p.y); ctx.lineTo(p.x + 9, p.y);
      ctx.moveTo(p.x, p.y - 9); ctx.lineTo(p.x, p.y + 9);
      ctx.stroke();
      this._label(names[i], p.x + 12, p.y, 35, '11px system-ui, sans-serif', 'rgba(255,214,150,0.85)');
    });
    ctx.restore();
  }

  _drawSelection(ctx, W, H, now) {
    const sel = this.selection;
    this._pulse = false;
    if (!sel) return;
    const h = this.locate(sel);
    if (!h) return;
    const p = this.screenOfEnu(...altAzToEnu(h.alt, h.az));
    const ins = this.insets;
    const onScreen = p.d > 0.05 && p.x > 8 && p.x < W - 8 && p.y > ins.top - 40 && p.y < H - ins.bottom + 40;
    ctx.save();
    if (onScreen) {
      const centered = Math.hypot(p.x - W / 2, p.y - H / 2) < Math.min(W, H) * 0.08;
      ctx.strokeStyle = '#ffc670';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 17, 0, 6.2832);
      ctx.stroke();
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(p.x + dx * 21, p.y + dy * 21);
        ctx.lineTo(p.x + dx * 29, p.y + dy * 29);
      }
      ctx.stroke();
      if (centered && !this.mqReduced) {
        const t = (now % 1400) / 1400;
        ctx.globalAlpha = 1 - t;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 17 + t * 34, 0, 6.2832);
        ctx.stroke();
        this._pulse = true;
      }
    } else {
      // Find arrow at the screen edge pointing the way to turn.
      const v = this.basis;
      const [e, n, u] = altAzToEnu(h.alt, h.az);
      let dx = e * v.r[0] + n * v.r[1] + u * v.r[2];
      let dy = -(e * v.u[0] + n * v.u[1] + u * v.u[2]);
      if (Math.hypot(dx, dy) < 1e-4) dx = 1; // exactly behind: pick right
      const len = Math.hypot(dx, dy);
      dx /= len; dy /= len;
      const mx = 40;
      const top = ins.top + 14;
      const bot = H - ins.bottom - 14;
      const cx = W / 2;
      const cy = (top + bot) / 2;
      const tx = Math.abs(dx) > 1e-6 ? (W / 2 - mx) / Math.abs(dx) : Infinity;
      const ty = Math.abs(dy) > 1e-6 ? ((bot - top) / 2) / Math.abs(dy) : Infinity;
      const t = Math.min(tx, ty);
      const ax = cx + dx * t;
      const ay = cy + dy * t;
      const ang = Math.atan2(dy, dx);
      ctx.translate(ax, ay);
      ctx.rotate(ang);
      const pulse = this.mqReduced ? 1 : 0.8 + 0.2 * Math.sin(now / 250);
      ctx.fillStyle = `rgba(255,198,112,${pulse})`;
      ctx.strokeStyle = 'rgba(20,12,0,0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(22, 0);
      ctx.lineTo(-12, -16);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-12, 16);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      this._pulse = !this.mqReduced;
    }
    ctx.restore();
  }

  // ------------------------------------------------------------ picking

  /** Nearest object under (x, y) within a touch-friendly radius, or null. */
  pickAt(x, y) {
    this._frame();
    const { basis, k, catalog: c, width: W, height: H } = this;
    const cx = W / 2;
    const cy = H / 2;
    const out = [0, 0];
    const view = this._viewObject();
    const project = this._projector();
    let best = null;
    let bestScore = Infinity;
    const consider = (score, desc) => {
      if (score < bestScore) { bestScore = score; best = desc; }
    };
    // Solar system
    this.bodies.forEach((b, i) => {
      if (b.type === 'planet' && (this.settings.showPlanets === false || b.mag > this.limit + 0.4)) return;
      const v = this.bodyEnu[i];
      const d = projectVec(basis, k, cx, cy, v[0], v[1], v[2], out);
      if (d < 0.05) return;
      const dist = Math.hypot(out[0] - x, out[1] - y);
      if (dist < 28) consider(dist - 6, { type: 'body', body: b });
    });
    // Stars
    const lim = this.limit;
    const enu = this.enu;
    for (let i = 0; i < c.count; i++) {
      if (c.mag[i] > lim) break;
      const d = projectVec(basis, k, cx, cy, enu[i * 3], enu[i * 3 + 1], enu[i * 3 + 2], out);
      if (d < 0.05) continue;
      const dx = out[0] - x;
      if (dx > 26 || dx < -26) continue;
      const dist = Math.hypot(dx, out[1] - y);
      // Generous reach (22 px+) so 'I see a star in the sky, tap it in the app' works with a thumb;
      // the brightest candidate wins when several are in reach (see bonus).
      const reach = c.hasProperName(i) ? 26 : 22;
      if (dist > reach) continue;
      const bonus = Math.max(0, 4.5 - c.mag[i]) * 2 + (c.hasProperName(i) ? 3 : 0);
      consider(dist - bonus, { type: 'star', index: i });
    }
    // Deep sky and poles
    c.dso.forEach((o, i) => {
      const v = this.dsoEnu[i];
      const d = projectVec(basis, k, cx, cy, v[0], v[1], v[2], out);
      if (d < 0.1) return;
      const dist = Math.hypot(out[0] - x, out[1] - y);
      const reach = Math.max(24, o.size * k * DEG);
      if (dist < reach) consider(dist - 4, { type: 'dso', id: o.id });
    });
    this.poleEnu.forEach((v, i) => {
      const d = projectVec(basis, k, cx, cy, v[0], v[1], v[2], out);
      if (d < 0.1) return;
      const dist = Math.hypot(out[0] - x, out[1] - y);
      if (dist < 24) consider(dist - 2, { type: 'pole', id: i ? 'polo-sur' : 'polo-norte' });
    });
    // Extra layers
    for (const layer of this.layers) {
      if (!layer.hitTest) continue;
      try {
        const hit = layer.hitTest(x, y, view, project);
        if (hit && hit.descriptor) consider(hit.dist - (hit.bonus ?? 0), { type: 'descriptor', descriptor: hit.descriptor });
      } catch (err) { console.error(`layer ${layer.id} hitTest failed:`, err); }
    }
    // Constellation labels (lowest priority)
    if (this.settings.showConstellations !== false) {
      for (const [id] of c.constellations) {
        const v = this.conLabelEnu.get(id);
        const d = projectVec(basis, k, cx, cy, v[0], v[1], v[2], out);
        if (d < 0.1) continue;
        const dist = Math.hypot((out[0] - x) * 0.6, out[1] - y);
        if (dist < 22) consider(dist + 14, { type: 'constellation', id });
      }
    }
    if (!best || bestScore > 30) return null;
    if (best.type === 'body') {
      const d = this.describe({ type: best.body.type, id: best.body.id });
      return d;
    }
    if (best.type === 'descriptor') return best.descriptor;
    return this.describe(best);
  }

  // ------------------------------------------------------------ interaction

  _attachControls() {
    const cv = this.canvas;
    cv.style.touchAction = 'none';
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture?.(e.pointerId);
      this._tween = null;
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._pointers.size === 1) {
        this._tapInfo = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
      } else {
        this._tapInfo = null;
        this._pinch = { d0: this._pointerDistance(), fov0: this.view.fov };
      }
    });
    cv.addEventListener('pointermove', (e) => {
      const p = this._pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (this._pointers.size >= 2 && this._pinch) {
        const d = this._pointerDistance();
        if (d > 0) this.setView({ fov: this._pinch.fov0 * (this._pinch.d0 / d) });
        return;
      }
      if (this._tapInfo) this._tapInfo.moved += Math.hypot(dx, dy);
      if (this.arActive) { if (this.onArDrag) this.onArDrag(dx, dy); return; }
      const degPerPx = this.view.fov / Math.max(this.width, this.height);
      const cosAlt = Math.max(0.35, Math.cos(this.view.alt * DEG));
      this.setView({ az: this.view.az - (dx * degPerPx) / cosAlt, alt: this.view.alt + dy * degPerPx });
    });
    const end = (e) => {
      const had = this._pointers.delete(e.pointerId);
      if (!had) return;
      const info = this._tapInfo;
      if (this._pointers.size < 2) this._pinch = null;
      if (info && this._pointers.size === 0 && e.type === 'pointerup') {
        if (info.moved < 8 && performance.now() - info.t < 600) {
          const r = cv.getBoundingClientRect();
          if (this.onTap) this.onTap(this.pickAt(e.clientX - r.left, e.clientY - r.top), e.clientX - r.left, e.clientY - r.top);
        }
      }
      if (this._pointers.size === 0) this._tapInfo = null;
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      this._tween = null;
      this.setView({ fov: this.view.fov * Math.exp(e.deltaY * 0.0015) });
    }, { passive: false });
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.resize()).observe(cv);
    window.addEventListener('resize', () => this.resize());
  }

  _pointerDistance() {
    const pts = [...this._pointers.values()];
    return pts.length < 2 ? 0 : Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }
}

export { RAD };
