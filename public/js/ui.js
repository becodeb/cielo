// DOM shell: top bar, search, bottom sheet with tabs, info card, hint pill, toasts.
import { altAzText, magLabel, fmtMag, timeLabel } from './format.js';
import { findHint } from './find.js';
import { registerSkyPanel, openSkySettings } from './panel-sky.js';

const SVG = (body) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const ICONS = {
  sky: SVG('<circle cx="12" cy="12" r="9"/><path d="M12 6l1.6 3.8 4 .4-3 2.7.9 4-3.5-2.1-3.5 2.1.9-4-3-2.7 4-.4z"/>'),
  moon: SVG('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  sat: SVG('<rect x="9" y="9" width="6" height="6" rx="1" transform="rotate(45 12 12)"/><path d="M5 5l3 3M16 16l3 3M3 9l4 4M11 17l4 4"/>'),
  book: SVG('<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7"/>'),
  search: SVG('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>'),
  ar: SVG('<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/>'),
  close: SVG('<path d="M6 6l12 12M18 6L6 18"/>'),
  dot: SVG('<circle cx="12" cy="12" r="3"/>'),
};

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const COLOR_WORDS = [[-0.1, 'azulada'], [0.2, 'blanco azulada'], [0.5, 'blanca'], [0.8, 'amarillenta (como el Sol)'], [1.2, 'anaranjada'], [9, 'rojiza']];
const colorWord = (bv) => (Number.isFinite(bv) ? COLOR_WORDS.find(([max]) => bv < max)[1] : null);
const SAT_KIND = { iss: 'Estación espacial', css: 'Estación espacial', hst: 'Telescopio espacial', rocket: 'Cohete abandonado (chatarra espacial)' };
const TYPE_LABEL = { radiant: 'Radiante de lluvia de meteoros', star: 'Estrella', planet: 'Planeta', sun: 'Estrella (nuestro Sol)', moon: 'Satélite natural', constellation: 'Constelación', dso: 'Objeto del cielo profundo', pole: 'Punto de referencia', satellite: 'Satélite artificial' };
const DSO_KIND = { galaxy: 'Galaxia vecina', nebula: 'Nebulosa', cluster: 'Cúmulo de estrellas', dark: 'Nube oscura de polvo' };

/** Rows and notes shown on the info card for a descriptor. */
export function describeForCard(d, app) {
  const rows = [];
  let sub = TYPE_LABEL[d.type] || 'Objeto';
  let note = '';
  if (d.type === 'star') {
    sub = `Estrella${d.constellationName ? ` · ${d.constellationName}` : ''}`;
    if (d.designation && d.designation !== d.name) rows.push(['Designación', d.designation]);
    rows.push(['Brillo', `magnitud ${fmtMag(d.mag)}, ${magLabel(d.mag)}`]);
    const c = colorWord(d.bv);
    if (c) rows.push(['Color', c]);
  } else if (d.type === 'planet') {
    rows.push(['Brillo', `magnitud ${fmtMag(d.mag)}, ${magLabel(d.mag)}`]);
    rows.push(['Distancia', `${d.distAu.toFixed(2)} UA · la luz tarda ${(d.distAu * 8.317).toFixed(1)} min`]);
    note = 'Los planetas no titilan tanto como las estrellas: su luz llega más firme.';
  } else if (d.type === 'sun') {
    rows.push(['Distancia', `${d.distAu.toFixed(3)} UA · la luz tarda ${(d.distAu * 8.317).toFixed(1)} min`]);
    note = 'Nunca mires al Sol directo, ni con binoculares.';
  } else if (d.type === 'moon') {
    sub = d.phaseName;
    rows.push(['Iluminada', `${Math.round(d.fraction * 100)}% · ${d.waxing ? 'va creciendo' : 'va menguando'}`]);
    rows.push(['Distancia', `${(Math.round(d.distKm / 1000) * 1000).toLocaleString('es-AR')} km`]);
    note = 'Desde el hemisferio sur la Luna se ve “al revés” que en el norte.';
  } else if (d.type === 'constellation') {
    sub = `Constelación · ${d.latin}`;
  } else if (d.type === 'dso') {
    sub = DSO_KIND[d.kind] || sub;
    if (Number.isFinite(d.mag)) rows.push(['Brillo', `magnitud ${fmtMag(d.mag)}`]);
  } else if (d.type === 'satellite') {
    sub = SAT_KIND[d.kind] || 'Satélite artificial';
    if (Number.isFinite(d.mag)) rows.push(['Brillo', `magnitud ${fmtMag(d.mag)} (aprox.), ${magLabel(d.mag)}`]);
  } else if (d.type === 'pole') {
    note = d.id === 'polo-sur'
      ? 'Todo el cielo parece girar alrededor de este punto. Su altura sobre el horizonte es igual a tu latitud.'
      : 'En el hemisferio sur queda bajo el horizonte: no se ve.';
  } else if (d.magnitude !== undefined || d.mag !== undefined) {
    const m = d.mag ?? d.magnitude;
    if (Number.isFinite(m)) rows.push(['Brillo', `magnitud ${fmtMag(m)}, ${magLabel(m)}`]);
  }
  return { sub, rows, note };
}

export function createUI(app) {
  const root = app.root;
  const $ = (sel) => root.querySelector(sel);
  const topbar = $('#topbar');
  const timeBtn = $('#time-btn');
  const nowBtn = $('#now-btn');
  const searchBtn = $('#search-btn');
  const arBtn = $('#ar-btn');
  const searchBox = $('#search-box');
  const searchInput = $('#search-input');
  const results = $('#search-results');
  const sheet = $('#sheet');
  const sheetTitle = $('#sheet-title');
  const sheetBody = $('#sheet-body');
  const tabs = $('#tabs');
  const card = $('#infocard');
  const hint = $('#hint');
  const toast = $('#toast');
  const redFilter = $('#redfilter');

  searchBtn.innerHTML = ICONS.search;
  arBtn.innerHTML = `${ICONS.ar}<span>AR</span>`;

  // ---------------------------------------------------------------- top bar
  function refreshTopbar() {
    const { date, live, location: loc } = app.state;
    timeBtn.querySelector('.t1').textContent = timeLabel(date, live);
    const limit = app.settings.showAllStars ? 6 : (app.settings.homeLimitMag ?? app.settings.limitMag);
    timeBtn.querySelector('.t2').textContent = `${loc.name} · hasta mag ${Number(limit).toFixed(1).replace('.', ',')}`;
    timeBtn.classList.toggle('shifted', !live);
    nowBtn.hidden = live;
    root.classList.toggle('time-shifted', !live);
  }
  app.on('settings', ({ key }) => { if (key === 'homeLimitMag' || key === 'showAllStars' || key === 'limitMag') refreshTopbar(); });
  nowBtn.addEventListener('click', () => app.goLive());
  app.on('time', refreshTopbar);
  app.on('tick', refreshTopbar);
  app.on('location', refreshTopbar);
  refreshTopbar();
  timeBtn.addEventListener('click', () => openSkySettings(app));

  // ---------------------------------------------------------------- panels / sheet
  let openId = null;
  let cleanup = null;
  const tabButtons = new Map();

  function renderTabs() {
    tabs.replaceChildren();
    tabButtons.clear();
    for (const p of app.panels) {
      const b = el('button', 'tab');
      b.type = 'button';
      b.dataset.panel = p.id;
      b.innerHTML = `${ICONS[p.icon] || p.icon || ICONS.dot}<span></span>`;
      b.querySelector('span').textContent = p.tabTitle || p.title;
      b.addEventListener('click', () => (openId === p.id ? closePanel() : openPanel(p.id)));
      tabs.append(b);
      tabButtons.set(p.id, b);
    }
    markTabs();
  }
  function markTabs() {
    for (const [id, b] of tabButtons) {
      const active = openId ? id === openId : id === 'sky';
      b.classList.toggle('active', active);
      b.setAttribute('aria-current', active ? 'page' : 'false');
    }
  }
  function openPanel(id) {
    const p = app.panels.find((x) => x.id === id);
    if (!p) return;
    if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
    openId = id;
    sheetTitle.textContent = p.title;
    sheetBody.replaceChildren();
    try {
      const out = p.render(sheetBody, app);
      if (typeof out === 'function') cleanup = out;
    } catch (err) {
      console.error(`panel ${id} failed:`, err);
      sheetBody.append(el('p', 'soon', 'No pude mostrar esta sección.'));
    }
    sheet.hidden = false;
    root.classList.add('sheet-open');
    markTabs();
    setInsets();
  }
  function closePanel() {
    if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
    openId = null;
    sheet.hidden = true;
    root.classList.remove('sheet-open');
    markTabs();
    setInsets();
  }
  $('#sheet-close').innerHTML = ICONS.close;
  $('#sheet-close').addEventListener('click', closePanel);
  app.on('panel:open', openPanel);
  app.on('panel:close', closePanel);
  app.on('select', (sel) => { if (sel) closePanel(); }); // tapping the sky returns to exploring
  app.on('panels', (p) => {
    renderTabs();
    if (p && openId === p.id) openPanel(p.id); // a feature replaced the stub
  });

  registerSkyPanel(app);

  // keep the sky's find-arrow clear of the bars
  function setInsets() {
    const top = topbar.getBoundingClientRect().bottom + 6;
    const bottomEl = $('#bottom');
    const bottom = window.innerHeight - bottomEl.getBoundingClientRect().top + 6;
    app.sky.insets = { top, bottom };
    app.sky.requestDraw();
  }
  window.addEventListener('resize', setInsets);
  new ResizeObserver(setInsets).observe($('#bottom'));

  // ---------------------------------------------------------------- search
  let hits = [];
  function openSearch() {
    root.classList.add('searching');
    searchBox.hidden = false;
    searchInput.value = '';
    results.replaceChildren();
    searchInput.focus();
  }
  function closeSearch() {
    root.classList.remove('searching');
    searchBox.hidden = true;
    results.replaceChildren();
    searchInput.blur();
  }
  searchBtn.addEventListener('click', () => (root.classList.contains('searching') ? closeSearch() : openSearch()));
  $('#search-cancel').addEventListener('click', closeSearch);
  function renderResults() {
    hits = app.search(searchInput.value, 7);
    results.replaceChildren();
    if (!searchInput.value.trim()) return;
    if (!hits.length) {
      results.append(el('div', 'result empty', 'No encontré nada con ese nombre.'));
      return;
    }
    hits.forEach((h) => {
      const b = el('button', 'result');
      b.type = 'button';
      b.append(el('span', 'r-name', h.label), el('span', 'r-sub', h.sub));
      b.addEventListener('click', () => choose(h));
      results.append(b);
    });
  }
  function choose(h) {
    const desc = app.sky.describe(h.ref);
    closeSearch();
    if (desc) app.goTo(desc);
  }
  searchInput.addEventListener('input', renderResults);
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && hits[0]) { e.preventDefault(); choose(hits[0]); }
    if (e.key === 'Escape') closeSearch();
  });

  // ---------------------------------------------------------------- info card
  let cardDesc = null;
  let providerToken = 0;
  function showCard(desc) {
    cardDesc = desc;
    const { sub, rows, note } = describeForCard(desc, app);
    card.replaceChildren();
    const head = el('div', 'card-head');
    const titles = el('div');
    titles.append(el('h3', '', desc.name || 'Objeto'), el('div', 'sub', sub));
    const x = el('button', 'icon-btn');
    x.type = 'button';
    x.setAttribute('aria-label', 'Cerrar');
    x.innerHTML = ICONS.close;
    x.addEventListener('click', () => app.select(null));
    head.append(titles, x);
    card.append(head);
    const pos = el('p', 'pos');
    pos.dataset.role = 'pos';
    card.append(pos);
    if (rows.length) {
      const dl = el('dl');
      for (const [k, v] of rows) dl.append(el('dt', '', k), el('dd', '', v));
      card.append(dl);
    }
    if (note) card.append(el('p', 'note', note));
    const extra = el('div', 'extra');
    card.append(extra);
    const find = el('button', 'btn', 'Ubicar en el cielo');
    find.type = 'button';
    find.addEventListener('click', () => app.goTo(desc));
    card.append(find);
    card.hidden = false;
    updateCardPos();
    const token = ++providerToken;
    for (const fn of app.infoProviders) {
      Promise.resolve()
        .then(() => fn(desc, app))
        .then((res) => { if (token === providerToken) appendExtra(extra, res); })
        .catch((err) => console.error('info provider failed:', err));
    }
    setInsets();
  }
  function appendExtra(box, res) {
    if (res === null || res === undefined) return;
    if (Array.isArray(res)) { res.forEach((r) => appendExtra(box, r)); return; }
    if (typeof res === 'string') { box.append(el('p', 'note', res)); return; }
    if (res instanceof Node) { box.append(res); return; }
    if (typeof res === 'object') {
      const s = el('section', 'extra-sec');
      if (res.title) s.append(el('h4', '', res.title));
      if (typeof res.body === 'string') s.append(el('p', '', res.body));
      else if (res.body instanceof Node) s.append(res.body);
      box.append(s);
    }
  }
  function updateCardPos() {
    const d = cardDesc;
    const p = card.querySelector('[data-role="pos"]');
    if (!d || !p) return;
    const h = app.sky.locate(d);
    p.textContent = h ? altAzText(h.alt, h.az) : '';
  }
  app.on('info:show', showCard);
  app.on('info:hide', () => { cardDesc = null; providerToken++; card.hidden = true; card.replaceChildren(); setInsets(); });
  app.on('select:update', (d) => { if (d === cardDesc) updateCardPos(); });

  // ---------------------------------------------------------------- find hint pill
  function updateHint() {
    const sel = app.selection;
    const h = sel && app.sky.locate(sel);
    if (!h) { hint.hidden = true; return; }
    const v = app.sky.view;
    const r = findHint(v, h, app.ar.active);
    const sp = app.sky.screenOfDescriptor(sel);
    const ins = app.sky.insets;
    const visible = sp && sp.d > 0.05 && sp.x > 0 && sp.x < app.sky.width && sp.y > ins.top && sp.y < app.sky.height - ins.bottom;
    const show = r.text && (app.ar.active || !visible);
    hint.hidden = !show;
    if (show) {
      hint.textContent = r.text;
      hint.classList.toggle('good', r.centered);
    }
  }
  app.on('view', updateHint);
  app.on('select', updateHint);
  app.on('select:update', updateHint);
  app.on('ar', updateHint);

  // ---------------------------------------------------------------- AR button, toasts, red mode
  arBtn.addEventListener('click', () => app.ar.toggle());
  const arStatus = $('#ar-status');
  let arStatusTimer = 0;
  app.on('ar', ({ active, state, note }) => {
    arBtn.classList.toggle('on', active);
    arBtn.setAttribute('aria-pressed', String(active));
    root.classList.toggle('ar-on', active);
    if (!active) { arStatus.hidden = true; return; }
    if (note) {
      arStatus.textContent = note;
      arStatus.hidden = false;
      clearTimeout(arStatusTimer);
      arStatusTimer = setTimeout(() => { arStatus.hidden = true; }, 10000);
    } else if (state === 'starting') {
      arStatus.textContent = 'Activando sensores…';
      arStatus.hidden = false;
    }
  });
  arStatus.addEventListener('click', () => { arStatus.hidden = true; });
  let toastTimer = 0;
  app.on('toast', ({ text, ms }) => {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, ms);
  });
  const applyRed = () => {
    redFilter.hidden = !app.settings.redMode;
    root.classList.toggle('red', Boolean(app.settings.redMode));
  };
  applyRed();
  app.on('settings', ({ key }) => { if (key === 'redMode') applyRed(); });

  // ---------------------------------------------------------------- welcome (first run)
  function showWelcome() {
    const w = $('#welcome');
    w.hidden = false;
    const msg = $('#welcome-msg');
    $('#welcome-gps').onclick = async () => {
      msg.textContent = 'Buscando tu ubicación…';
      try {
        const { lat, lon } = await app.locate();
        app.setLocation({ name: 'Casa', lat, lon });
        w.hidden = true;
      } catch (err) {
        msg.textContent = err.message;
      }
    };
    $('#welcome-manual').onclick = () => { w.hidden = true; openSkySettings(app); };
    $('#welcome-default').onclick = () => {
      app.setLocation({ ...app.location, name: 'Buenos Aires' });
      w.hidden = true;
    };
  }

  renderTabs();
  setInsets();
  if (app.firstRun) showWelcome();
  return { openPanel, closePanel, openSearch, closeSearch, setInsets, showCard };
}
