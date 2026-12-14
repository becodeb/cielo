// Cielo app core: state, event bus, settings, time, location, selection and the
// extension API (layers, panels, info providers). The DOM lives in ui.js.
import { loadCatalog } from './catalog.js';
import { Sky } from './sky.js';
import { createUI } from './ui.js';
import { createAR } from './ar.js';
import { plugins } from './plugins.js';
import { registerStubPanels } from './panels.js';

const LS = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(`cielo.v1.${key}`);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try { localStorage.setItem(`cielo.v1.${key}`, JSON.stringify(value)); } catch { /* private mode */ }
  },
};

export const DEFAULT_LOCATION = { name: 'Buenos Aires', lat: -34.6, lon: -58.4, isDefault: true };
export const DEFAULT_SETTINGS = {
  limitMag: 6,
  showConstellations: true,
  showStarNames: true,
  showPlanets: true,
  showMilkyWay: true,
  showGrid: false,
  showGround: true,
  realisticSky: true, // fade stars in twilight / daylight
  redMode: false,
  declination: 'auto', // 'auto' = estimate from location, or a number in degrees (east positive)
};

export async function createApp({ canvas, root = document.body }) {
  const catalog = await loadCatalog(new URL('../data/', import.meta.url).href);
  const listeners = new Map();
  const panels = new Map();
  const infoProviders = [];

  // ---- settings: plain-looking object that persists and notifies on assignment
  const stored = LS.get('settings', {});
  const settingsData = { ...DEFAULT_SETTINGS, ...stored };
  const settings = new Proxy(settingsData, {
    set(target, key, value) {
      if (target[key] === value) return true;
      target[key] = value;
      LS.set('settings', target);
      app.emit('settings', { key, value });
      sky.requestDraw();
      return true;
    },
  });

  const home = LS.get('home', null);
  const state = {
    date: new Date(),
    live: true,
    location: home || { ...DEFAULT_LOCATION },
    selection: null,
  };

  const sky = new Sky(canvas, catalog, { settings });

  const app = {
    catalog,
    sky,
    settings,
    root,
    infoProviders,
    state,
    firstRun: !home,

    // ---------- event bus
    on(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, new Set());
      listeners.get(evt).add(fn);
      return () => app.off(evt, fn);
    },
    off(evt, fn) { listeners.get(evt)?.delete(fn); },
    emit(evt, payload) {
      for (const fn of [...(listeners.get(evt) || [])]) {
        try { fn(payload); } catch (err) { console.error(`listener for "${evt}" failed:`, err); }
      }
    },

    // ---------- time
    get date() { return state.date; },
    get isLive() { return state.live; },
    /** The effective "now" for the sky (real time when live, the chosen instant otherwise). */
    time() { return state.live ? new Date() : state.date; },
    setDate(date, { live = false } = {}) {
      state.date = date;
      state.live = live;
      sky.live = live;
      sky.update(date, state.location.lat, state.location.lon);
      refreshSelection();
      app.emit('time', { date, live });
    },
    shiftTime(ms) { app.setDate(new Date(state.date.getTime() + ms), { live: false }); },
    goLive() { app.setDate(new Date(), { live: true }); },

    // ---------- location
    get location() { return state.location; },
    setLocation({ name, lat, lon }, { save = true } = {}) {
      const loc = { name: name || 'Casa', lat: Number(lat), lon: Number(lon) };
      if (!Number.isFinite(loc.lat) || !Number.isFinite(loc.lon) || Math.abs(loc.lat) > 90 || Math.abs(loc.lon) > 180) {
        throw new Error('Coordenadas inválidas');
      }
      state.location = loc;
      if (save) { LS.set('home', loc); app.firstRun = false; }
      sky.update(state.date, loc.lat, loc.lon);
      refreshSelection();
      app.emit('location', loc);
    },
    /** Ask the browser for the position; resolves {lat, lon} or rejects with a Spanish message. */
    locate() {
      return new Promise((resolve, reject) => {
        if (!('geolocation' in navigator)) return reject(new Error('Este navegador no puede darme tu ubicación.'));
        if (!window.isSecureContext) return reject(new Error('El navegador solo da la ubicación en conexiones seguras (HTTPS). Cargala a mano por ahora.'));
        navigator.geolocation.getCurrentPosition(
          (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
          (e) => reject(new Error(e.code === 1 ? 'No diste permiso para usar la ubicación.' : 'No pude averiguar dónde estás. Probá de nuevo o cargala a mano.')),
          { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 },
        );
      });
    },

    // ---------- selection and info
    get selection() { return state.selection; },
    /** Select an object descriptor (or null). Opens the info card unless {info:false}. */
    select(desc, { info = true } = {}) {
      state.selection = desc || null;
      sky.selection = state.selection;
      sky.requestDraw();
      app.emit('select', state.selection);
      if (state.selection && info) app.showInfo(state.selection);
      else if (!state.selection) app.emit('info:hide');
    },
    /** Open the info card for a descriptor without changing the selection. */
    showInfo(desc) { app.emit('info:show', desc); },
    hideInfo() { app.emit('info:hide'); },
    /**
     * Extra card content: fn(descriptor, app) -> null | string | Node | {title, body} | array | Promise of those.
     */
    registerInfoProvider(fn) {
      infoProviders.push(fn);
      return () => { const i = infoProviders.indexOf(fn); if (i >= 0) infoProviders.splice(i, 1); };
    },
    /** Select and bring into view (drag mode) or guide with the arrow (AR mode). */
    goTo(desc) {
      if (!desc) return;
      app.select(desc);
      const h = sky.locate(desc);
      if (h && !app.ar.active) sky.animateTo(h.az, Math.max(-60, Math.min(85, h.alt)));
    },
    search(query, limit) { return catalog.search(query, limit); },

    // ---------- extension API
    registerLayer(layer) { return sky.addLayer(layer); },
    registerPanel(panel) {
      const p = { order: 100, icon: 'dot', ...panel };
      panels.set(p.id, p);
      app.emit('panels', p);
      return () => { panels.delete(p.id); app.emit('panels', null); };
    },
    get panels() { return [...panels.values()].sort((a, b) => a.order - b.order); },
    openPanel(id) { app.emit('panel:open', id); },
    closePanel() { app.emit('panel:close'); },
    toast(text, ms = 3500) { app.emit('toast', { text, ms }); },
  };

  function refreshSelection() {
    const sel = state.selection;
    if (!sel) return;
    if (['star', 'sun', 'moon', 'planet', 'constellation', 'dso', 'pole'].includes(sel.type) && typeof sel.locate !== 'function') {
      const fresh = sky.describe({ type: sel.type, id: sel.id, index: sel.index });
      if (fresh) Object.assign(sel, fresh);
    } else {
      const h = sky.locate(sel);
      if (h) { sel.alt = h.alt; sel.az = h.az; }
    }
    app.emit('select:update', sel);
  }

  sky.onTap = (desc) => app.select(desc);
  sky.onViewChange = (view) => app.emit('view', view);
  sky.update(state.date, state.location.lat, state.location.lon);
  app.ar = createAR(app);
  registerStubPanels(app);
  app.ui = createUI(app);

  // 1 Hz clock in live mode
  setInterval(() => {
    if (!state.live || document.hidden) return;
    state.date = new Date();
    sky.update(state.date, state.location.lat, state.location.lon);
    refreshSelection();
    app.emit('tick', state.date);
  }, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.live) app.goLive(); });

  window.cielo = app; // handy for plugins, debugging and browser tests
  for (const path of plugins) {
    try {
      const mod = await import(path);
      await mod.install?.(app);
    } catch (err) {
      console.error(`plugin ${path} failed to load:`, err);
    }
  }
  app.emit('ready');
  registerServiceWorker(app);
  return app;
}

/** Offline shell + updates. Needs a secure context (HTTPS or localhost) and a templated build id. */
function registerServiceWorker(app) {
  const build = document.querySelector('meta[name="cielo-build"]')?.content;
  if (!('serviceWorker' in navigator) || !window.isSecureContext || !build || build.startsWith('__')) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) app.toast('Hay una versión nueva de Cielo. Se usa al volver a abrir la app.', 6000);
  });
  // /sw has no .js extension and carries the build in the query: a CDN cannot serve an old worker.
  app.serviceWorker = navigator.serviceWorker.register(`/sw?b=${build}`, { scope: '/' }).catch((err) => {
    console.warn('service worker not registered:', err);
    return null;
  });
}

if (typeof document !== 'undefined' && document.getElementById('sky')) {
  createApp({ canvas: document.getElementById('sky') }).catch((err) => {
    console.error(err);
    document.body.insertAdjacentHTML('beforeend', `<p class="fatal">No pude cargar el cielo: ${String(err.message || err)}</p>`);
  });
}
