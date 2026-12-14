// Meteor showers: radiants on the sky, expected rates for home, a tap counter and
// "Esta noche" items. Lives as a tab inside the "Satélites y meteoros" panel.
import { el, store, injectStyles, button } from '../events-ui.js';
import { pad2 } from '../format.js';
import { equatorialToHorizontal, altAzToEnu } from '../astro.js';
import { whenLabel, dir8 } from '../satellites/sat-text.js';
import {
  inWindow, activityFactor, radiantAt, rateNow, bestHour, nextPeak, nearestPeak, maxRadiantAlt,
} from './meteor-core.js';

const hm = (ms) => `${pad2(new Date(ms).getHours())}:${pad2(new Date(ms).getMinutes())}`;
const rateWords = (hr) => (hr < 1 ? 'casi ninguno' : `unos ${Math.round(hr)} por hora`);
const daysWords = (ms) => {
  const d = Math.round(ms / 86400000);
  return d <= 0 ? 'hoy' : d === 1 ? 'mañana' : `en ${d} días`;
};

export async function install(app) {
  const events = (app.skyEvents ||= { tabs: [], active: 'sats' });
  let showers = [];
  try {
    const res = await fetch(new URL('../../data/meteor-showers.json', import.meta.url));
    showers = (await res.json()).showers;
  } catch (err) {
    console.error('meteor showers data failed:', err);
    return;
  }
  const byId = new Map(showers.map((s) => [s.id, s]));
  const baseLimit = () => {
    const v = app.settings.homeLimitMag ?? app.settings.limitMag;
    return Number.isFinite(v) ? v : 6;
  };
  const loc = () => app.location;
  const now = () => app.time();

  // ---------------------------------------------------------------- active set (cached per minute)
  let cache = { key: '', list: [] };
  function activeShowers(date = now()) {
    const { lat, lon } = loc();
    const key = `${Math.floor(date.getTime() / 60000)}|${lat}|${lon}`;
    if (cache.key === key) return cache.list;
    const list = [];
    for (const sh of showers) {
      if (!inWindow(sh, date)) continue;
      const factor = activityFactor(sh, date);
      if (factor * sh.zhr < 1.5) continue;
      const rad = radiantAt(sh, date);
      list.push({ sh, factor, ra: rad.ra, dec: rad.dec });
    }
    cache = { key, list };
    return list;
  }

  function descFor(sh) {
    const locate = () => {
      const r = radiantAt(sh, now());
      const h = equatorialToHorizontal(r.ra, r.dec, now(), loc().lat, loc().lon);
      return { alt: h.alt, az: h.az };
    };
    const h = locate();
    return { type: 'radiant', id: sh.id, name: `Radiante de las ${sh.name}`, alt: h.alt, az: h.az, mag: null, locate };
  }

  // ---------------------------------------------------------------- sky layer
  let drawn = [];
  const streaks = [];
  let lastT = 0;
  const simulating = () => app.settings.simulateMeteors === true;

  function draw(ctx, view, project) {
    drawn = [];
    const act = activeShowers();
    ctx.lineCap = 'round';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (const a of act) {
      const p = project.radec(a.ra, a.dec);
      if (!p) continue;
      const [x, y] = p;
      const alpha = 0.45 + 0.4 * Math.min(1, a.factor);
      ctx.strokeStyle = `rgba(255,198,112,${alpha})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const t = (i * Math.PI) / 4;
        ctx.moveTo(x + Math.cos(t) * 3, y + Math.sin(t) * 3);
        ctx.lineTo(x + Math.cos(t) * 9, y + Math.sin(t) * 9);
      }
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(5,8,18,0.8)';
      ctx.strokeText(a.sh.name, x + 13, y);
      ctx.fillStyle = `rgba(255,214,150,${alpha + 0.1})`;
      ctx.fillText(a.sh.name, x + 13, y);
      const h = equatorialToHorizontal(a.ra, a.dec, view.date, view.lat, view.lon);
      if (h.alt > 0) drawn.push({ x, y, sh: a.sh });
    }
    if (simulating() && act.length) drawStreaks(ctx, project, act);
  }

  function drawStreaks(ctx, project, act) {
    const t = performance.now();
    const dt = lastT ? Math.min(100, t - lastT) : 16;
    lastT = t;
    if (Math.random() < dt / 2200 && streaks.length < 4) {
      const a = act[Math.floor(Math.random() * act.length)];
      const h = equatorialToHorizontal(a.ra, a.dec, app.time(), loc().lat, loc().lon);
      const R = altAzToEnu(h.alt, h.az);
      let U = [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5];
      const d = U[0] * R[0] + U[1] * R[1] + U[2] * R[2];
      U = U.map((u, i) => u - d * R[i]);
      const n = Math.hypot(...U);
      streaks.push({ R, U: U.map((u) => u / n), a0: (10 + Math.random() * 35) * (Math.PI / 180), len: (6 + Math.random() * 14) * (Math.PI / 180), born: t, life: 700 + Math.random() * 500 });
    }
    ctx.lineWidth = 1.6;
    for (let i = streaks.length - 1; i >= 0; i--) {
      const s = streaks[i];
      const k = (t - s.born) / s.life;
      if (k >= 1) { streaks.splice(i, 1); continue; }
      const head = s.a0 + s.len * k;
      const tail = s.a0 + s.len * Math.max(0, k - 0.5);
      ctx.beginPath();
      let ok = false;
      for (let j = 0; j <= 5; j++) {
        const th = tail + ((head - tail) * j) / 5;
        const v = [0, 1, 2].map((c) => Math.cos(th) * s.R[c] + Math.sin(th) * s.U[c]);
        const p = project.enu(v[0], v[1], v[2]);
        if (!p) continue;
        if (!ok) { ctx.moveTo(p[0], p[1]); ok = true; } else ctx.lineTo(p[0], p[1]);
      }
      ctx.strokeStyle = `rgba(255,240,215,${0.75 * (1 - k)})`;
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,198,112,0.8)';
    ctx.fillText('Simulación de meteoros', 12, 96);
  }

  function hitTest(x, y) {
    let best = null;
    for (const d of drawn) {
      const dist = Math.hypot(d.x - x, d.y - y);
      if (dist < 30 && (!best || dist < best.dist)) best = { d, dist };
    }
    return best && { descriptor: descFor(best.d.sh), dist: best.dist, bonus: 4 };
  }

  const registerLayer = () => app.registerLayer({ id: 'meteor-radiants', order: 62, animated: simulating(), draw, hitTest });
  registerLayer();
  app.on('settings', ({ key }) => { if (key === 'simulateMeteors') registerLayer(); });

  // ---------------------------------------------------------------- info card
  app.registerInfoProvider((d) => {
    if (d.type !== 'radiant') return null;
    const sh = byId.get(d.id);
    if (!sh) return null;
    const date = now();
    const { lat, lon } = loc();
    const r = rateNow(sh, date, lat, lon, baseLimit());
    const best = bestHour(sh, date, lat, lon, baseLimit());
    const out = [{
      title: 'Qué es un radiante',
      body: 'Los meteoros de una lluvia parecen salir todos de un mismo punto del cielo, el radiante, por un efecto de perspectiva (como las vías del tren que se juntan a lo lejos). Se mueve despacio de una noche a otra.',
    }];
    const lines = [];
    lines.push(r.alt > 0 ? `Ahora: ${rateWords(r.hr)}.` : 'Ahora el radiante está bajo el horizonte: no se ve ninguno de esta lluvia.');
    if (best && best.hr >= 0.5) lines.push(`Mejor hora de esta noche: ${hm(best.t)} (${rateWords(best.hr)}, radiante a ${Math.round(best.alt)}° de altura).`);
    lines.push(`Calculado para un cielo donde se ven estrellas hasta magnitud ${r.lm.toFixed(1)}${r.moonAlt > 0 && r.moonFraction > 0.2 ? ' (la Luna ilumina el cielo y tapa los meteoros débiles)' : ''}.`);
    out.push({ title: 'Cuántos se ven', body: lines.join(' ') });
    out.push({
      title: 'Cómo mirar',
      body: 'No mires al radiante: los meteoros más largos aparecen a 40 o 60° de él. Acostate mirando al cielo, esperá 20 minutos a que se acostumbren los ojos y no uses el celular (o usá el modo rojo).',
    });
    const peak = nextPeak(sh, date);
    out.push({ title: 'Pico y origen', body: `Pico: ${whenLabel(new Date(peak))} (${daysWords(peak - date.getTime())}). Viene de ${sh.parent}. ${sh.curiosity}` });
    out.push(button('Contar meteoros', 'btn small primary', () => { events.active = 'meteors'; app.openPanel('satellites'); }));
    return out;
  });

  // ---------------------------------------------------------------- featured shower
  /** Active shower with the best expected rate tonight, else the next peak that is visible from here. */
  function featured(date = now()) {
    const { lat, lon } = loc();
    let top = null;
    for (const a of activeShowers(date)) {
      if (maxRadiantAlt(a.sh, lat) < 10) continue;
      const best = bestHour(a.sh, date, lat, lon, baseLimit());
      if (best && (!top || best.hr > top.best.hr)) top = { sh: a.sh, best };
    }
    if (top) return { active: true, ...top };
    let nxt = null;
    for (const sh of showers) {
      if (maxRadiantAlt(sh, lat) < 10) continue;
      const t = nextPeak(sh, date);
      if (!nxt || t < nxt.t) nxt = { sh, t };
    }
    return nxt && { active: false, ...nxt };
  }

  // ---------------------------------------------------------------- counter
  const SESSION_KEY = 'meteor-session';
  const loadSession = () => {
    const s = store.get(SESSION_KEY, null);
    if (!s || Date.now() - (s.events.at(-1) ?? s.start) > 6 * 3600000) return null;
    return s;
  };
  function tap(showerId) {
    let s = loadSession();
    if (!s) s = { start: Date.now(), shower: showerId, events: [] };
    s.events.push(Date.now());
    store.set(SESSION_KEY, s);
    try { navigator.vibrate?.(30); } catch { /* unsupported */ }
    return s;
  }

  // ---------------------------------------------------------------- panel tab
  function renderMeteors(box) {
    const { lat, lon } = loc();
    const f = featured();
    const hero = el('div', 'ev-sec');
    hero.append(el('h3', '', 'Lluvia de meteoros'));
    if (!f) hero.append(el('p', 'ev-note', 'No hay lluvias importantes que se vean desde acá en este momento.'));
    else if (f.active) {
      const r = rateNow(f.sh, now(), lat, lon, baseLimit());
      const t1 = el('p', 'ev-t1', `${f.sh.name}: ${rateWords(r.hr)} ahora`);
      t1.style.fontSize = '17px';
      hero.append(t1);
      hero.append(el('p', 'ev-t2', f.best.hr >= 0.5 ? `Mejor hora esta noche: ${hm(f.best.t)} (${rateWords(f.best.hr)}). El radiante está a ${Math.round(f.best.alt)}° de altura, hacia el ${dir8(f.best.az)}.` : 'Esta noche el radiante queda muy bajo para ver meteoros.'));
      hero.append(el('p', 'ev-note', `Calculado para tu cielo: estrellas hasta magnitud ${f.best.lm.toFixed(1)}. Cielo más oscuro, más meteoros.`));
      const b = button('Ver el radiante en el cielo', 'btn primary', () => app.goTo(descFor(f.sh)));
      b.style.width = '100%';
      hero.append(b);
    } else {
      hero.append(el('p', 'ev-t1', `Próxima: ${f.sh.name}`));
      hero.append(el('p', 'ev-t2', `Pico ${whenLabel(new Date(f.t))} (${daysWords(f.t - Date.now())}), hasta ${f.sh.zhr} por hora con cielo perfecto.`));
      const b = button('Ver dónde queda el radiante', 'btn small', () => app.goTo(descFor(f.sh)));
      b.style.width = '100%';
      hero.append(b);
    }

    // counter
    const cnt = el('div', 'ev-sec');
    cnt.append(el('h3', '', 'Contá los que ves'));
    const stats = el('div', 'ev-count');
    const nCell = el('div');
    const rCell = el('div');
    stats.append(nCell, rCell);
    const big = button('¡Vi uno!', 'ev-big', () => { tap(f?.sh.id); paint(); });
    const reset = button('Empezar de nuevo', 'ev-chip', () => { store.set(SESSION_KEY, null); paint(); });
    cnt.append(big, stats, reset);
    function paint() {
      const s = loadSession();
      const n = s ? s.events.length : 0;
      nCell.replaceChildren(el('b', '', String(n)), el('span', '', 'vistos esta noche'));
      let obs = '–';
      let sub = 'por hora (esperá 10 min)';
      if (s) {
        const hrs = (Date.now() - s.start) / 3600000;
        if (hrs >= 1 / 6) { obs = (n / hrs).toFixed(1); sub = 'por hora'; }
      }
      if (f?.active) {
        const exp = rateNow(f.sh, now(), lat, lon, baseLimit()).hr;
        sub += ` · esperados ${Math.round(exp)}`;
      }
      rCell.replaceChildren(el('b', '', obs), el('span', '', sub));
    }
    paint();

    // secondary: calendar and simulation
    const more = el('details', 'ev-details');
    more.append(el('summary', '', 'Más: calendario y simulación'));
    const lab = el('label', 'ev-toggle');
    const inp = el('input');
    inp.type = 'checkbox';
    inp.checked = simulating();
    inp.addEventListener('change', () => { app.settings.simulateMeteors = inp.checked; });
    lab.append(inp, el('span', '', 'Simular meteoros saliendo del radiante (es solo una animación)'));
    more.append(lab);
    const date = now();
    const rows = showers
      .map((sh) => ({ sh, t: nextPeak(sh, date), active: inWindow(sh, date) && activityFactor(sh, date) * sh.zhr >= 1.5, vis: maxRadiantAlt(sh, lat) >= 10 }))
      .sort((a, b) => a.t - b.t);
    for (const r of rows) {
      const row = el('div', 'ev-item');
      const m = el('button', 'ev-main');
      m.type = 'button';
      const t1 = el('span', 'ev-t1', r.sh.name);
      if (r.active) t1.append(el('span', 'ev-badge', 'activa ahora'));
      m.append(t1, el('span', 'ev-t2', `Pico ${whenLabel(new Date(r.t))} · hasta ${r.sh.zhr}/h${r.vis ? '' : ' · casi no se ve desde acá'}`));
      m.addEventListener('click', () => { if (r.vis) app.goTo(descFor(r.sh)); else app.toast('Su radiante queda bajo el horizonte desde tu latitud.'); });
      row.append(m);
      more.append(row);
    }
    box.append(hero, cnt, more);
    void nearestPeak;
    return null;
  }

  events.tabs.push({ id: 'meteors', label: 'Meteoros', render: (box) => { injectStyles(); return renderMeteors(box); } });

  // ---------------------------------------------------------------- "Esta noche"
  (app.tonightProviders ||= []).push(async () => {
    try {
      const out = [];
      const f = featured();
      if (!f) return out;
      const date = now();
      if (f.active && f.best.hr >= 1) {
        const peakMs = nearestPeak(f.sh, date);
        const days = Math.abs(peakMs - date.getTime()) / 86400000;
        out.push({
          id: 'meteor-tonight',
          priority: days < 1.5 ? 95 : days < 5 ? 80 : 55,
          icon: 'sky',
          title: `Lluvia de ${f.sh.name} esta noche`,
          text: `Mejor hora: ${hm(f.best.t)}, con ${rateWords(f.best.hr)} (radiante a ${Math.round(f.best.alt)}° de altura, hacia el ${dir8(f.best.az)}). Mirá lejos del radiante, acostado, sin celular.`,
          action: { label: 'Ver el radiante', descriptor: descFor(f.sh) },
        });
      } else if (!f.active && f.t - date.getTime() < 7 * 86400000) {
        out.push({
          id: 'meteor-peak-soon',
          priority: 60,
          icon: 'sky',
          title: `Pico de las ${f.sh.name} ${daysWords(f.t - date.getTime())}`,
          text: `La lluvia llega a su máximo ${whenLabel(new Date(f.t))}.`,
          action: { label: 'Ver dónde', descriptor: descFor(f.sh) },
        });
      }
      return out;
    } catch (err) {
      console.error('meteor tonight provider failed:', err);
      return [];
    }
  });

  app.meteors = { showers, activeShowers, featured, descFor, drawnIds: () => drawn.map((d) => d.sh.id) };
}
