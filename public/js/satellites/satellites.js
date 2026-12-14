// Naked-eye satellites: live layer on the sky, info card details, pass predictions
// (Web Worker), the "Satélites y meteoros" panel and "Esta noche" items.
import { el, store, injectStyles, button } from '../events-ui.js';
import { pad2 } from '../format.js';
import {
  prepareSats, makeObserver, SunTrack, makeCtx, satAt, heightSpeed, makeGrid, findPassesForSat,
} from './sat-core.js';
import { whenLabel, countdown, altWords, brightnessWords, magText, reasonText, dir8, passSummary } from './sat-text.js';

const TLE_URL = '/api/tle';
const DAYS_AHEAD = 3;
const REFRESH_PASSES_MS = 90 * 60 * 1000;
const BRIGHT_MAG = 3.5;

const KIND_BLURB = {
  iss: 'Es un laboratorio donde viven astronautas, del tamaño de una cancha de fútbol. Da una vuelta a la Tierra cada 92 minutos, a unos 400 km de altura: en una noche puede pasar varias veces.',
  css: 'Es la estación espacial china. Orbita a unos 390 km de altura y da una vuelta a la Tierra cada 92 minutos aproximadamente.',
  hst: 'Es el telescopio espacial Hubble: toma fotos del universo desde unos 540 km de altura. Se ve como un punto tenue.',
  rocket: 'Es la etapa de un cohete que quedó girando alrededor de la Tierra después de poner un satélite en órbita. Ya no sirve: es chatarra espacial. Suele brillar y apagarse porque va dando vueltas.',
  other: 'Es un satélite artificial: un objeto que construimos y que da vueltas alrededor de la Tierra.',
};

const shortName = (sat) => ({ iss: 'ISS', css: 'Tiangong', hst: 'Hubble' }[sat.kind] || (sat.friendly.length > 22 ? `${sat.friendly.slice(0, 21)}…` : sat.friendly));
const subjectName = (sat) => ({ iss: 'La ISS', css: 'La estación china Tiangong', hst: 'El telescopio Hubble' }[sat.kind] || sat.friendly);

export async function install(app) {
  const events = (app.skyEvents ||= { tabs: [], active: 'sats' });
  const S = {
    sats: [],
    byId: new Map(),
    sunTrack: new SunTrack(),
    obsKey: '',
    obs: null,
    cands: [],
    candT: -Infinity,
    drawn: [],
    passes: [],
    passStatus: 'idle', // idle | loading | ready | error
    passProgress: 0,
    passesAt: 0,
    tle: null, // {fetchedAt, source, stale}
    stats: { frames: 0, avgMs: 0, maxMs: 0, lastN: 0 },
  };
  let tleResolve;
  const tleReady = new Promise((r) => { tleResolve = r; });
  let passResolve;
  let passReady = new Promise((r) => { passResolve = r; });

  const getObs = () => {
    const { lat, lon } = app.location;
    const key = `${lat},${lon}`;
    if (key !== S.obsKey) { S.obsKey = key; S.obs = makeObserver(lat, lon); S.candT = -Infinity; }
    return S.obs;
  };
  const stateOf = (sat, ms) => satAt(sat, getObs(), makeCtx(ms, getObs(), S.sunTrack));
  const nowMs = () => app.time().getTime();

  // ------------------------------------------------------------------ data
  async function loadTle() {
    const cached = store.get('tle', null);
    try {
      const res = await fetch(TLE_URL, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const sats = await res.json();
      if (!Array.isArray(sats) || !sats.length) throw new Error('empty');
      const hdr = Date.parse(res.headers.get('x-tle-fetched-at') || '');
      const fetchedAt = Number.isFinite(hdr) ? hdr : Date.now();
      store.set('tle', { fetchedAt, sats });
      return { sats, fetchedAt, source: 'network', stale: res.headers.get('x-tle-stale') === '1' };
    } catch (err) {
      if (cached?.sats?.length) return { sats: cached.sats, fetchedAt: cached.fetchedAt, source: 'cache', stale: true };
      throw err;
    }
  }

  function setSats(list) {
    S.sats = list;
    S.byId = new Map(list.map((s) => [s.id, s]));
    S.candT = -Infinity;
  }

  let rawTles = [];
  loadTle().then((t) => {
    rawTles = t.sats;
    S.tle = { fetchedAt: t.fetchedAt, source: t.source, stale: t.stale };
    setSats(prepareSats(t.sats));
    app.sky.requestDraw();
    computePasses();
    app.emit('satellites:data', S.tle);
  }).catch((err) => {
    S.tle = { error: String(err.message || err) };
    S.passStatus = 'error';
    app.emit('satellites:data', S.tle);
  }).finally(() => tleResolve());

  // ------------------------------------------------------------------ pass prediction
  let worker = null;
  let jobId = 0;

  function finishPasses(passes, job) {
    if (job !== jobId) return;
    S.passes = passes;
    S.passStatus = 'ready';
    S.passesAt = Date.now();
    passResolve();
    app.emit('satellites:passes');
  }

  async function computeOnMainThread(job, startMs) {
    const obs = makeObserver(app.location.lat, app.location.lon);
    const track = new SunTrack();
    const grid = makeGrid(startMs, DAYS_AHEAD, obs, track);
    const out = [];
    for (let i = 0; i < S.sats.length; i++) {
      if (job !== jobId) return;
      out.push(...findPassesForSat(S.sats[i], obs, track, grid));
      S.passProgress = (i + 1) / S.sats.length;
      if (i % 4 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    finishPasses(out.sort((a, b) => a.start - b.start), job);
  }

  function computePasses() {
    if (!S.sats.length) return;
    const job = ++jobId;
    S.passStatus = 'loading';
    S.passProgress = 0;
    app.emit('satellites:passes');
    const startMs = Date.now();
    const payload = {
      job,
      sats: rawTles,
      lat: app.location.lat,
      lon: app.location.lon,
      startMs,
      days: DAYS_AHEAD,
    };
    try {
      worker ||= new Worker(new URL('./pass-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (ev) => {
        const m = ev.data;
        if (m.job !== jobId) return;
        if (m.error) { computeOnMainThread(job, startMs); return; }
        if (m.done) finishPasses(m.passes, job);
        else { S.passProgress = m.progress; app.emit('satellites:progress'); }
      };
      worker.onerror = () => { worker = null; computeOnMainThread(job, startMs); };
      worker.postMessage(payload);
    } catch {
      computeOnMainThread(job, startMs);
    }
  }
  app.on('location', () => { passReady = new Promise((r) => { passResolve = r; }); computePasses(); });
  setInterval(() => { if (S.passStatus === 'ready' && Date.now() - S.passesAt > REFRESH_PASSES_MS) computePasses(); }, 5 * 60 * 1000);

  const upcoming = () => S.passes.filter((p) => p.end > Date.now());

  // ------------------------------------------------------------------ descriptors
  function descFor(sat, st) {
    return {
      type: 'satellite',
      kind: sat.kind,
      id: sat.id,
      name: sat.friendly,
      mag: st ? st.mag : null,
      alt: st ? st.alt : 0,
      az: st ? st.az : 0,
      range: st ? st.range : null,
      sunlit: st ? st.sunlit : false,
      visible: st ? st.visible : false,
      locate: () => {
        const s = stateOf(sat, nowMs());
        return s ? { alt: s.alt, az: s.az } : null;
      },
    };
  }

  // ------------------------------------------------------------------ sky layer
  function refreshCandidates(ms, ctx, obs) {
    S.cands = [];
    for (const sat of S.sats) {
      const st = satAt(sat, obs, ctx);
      if (st && st.alt > -25) S.cands.push(sat);
    }
    S.candT = ms;
  }

  function drawLayer(ctx, view, project) {
    if (!S.sats.length || app.settings.showSatellites === false) { S.drawn = []; return; }
    const t0 = performance.now();
    const ms = nowMs();
    const obs = getObs();
    const c = makeCtx(ms, obs, S.sunTrack);
    if (Math.abs(ms - S.candT) > 4000) refreshCandidates(ms, c, obs);
    const showHidden = app.settings.showHiddenSats === true;
    const selId = app.selection?.type === 'satellite' ? app.selection.id : null;
    const items = [];
    for (const sat of S.cands) {
      const st = satAt(sat, obs, c);
      if (!st || st.alt < 0) continue;
      if (!st.visible && !showHidden && sat.id !== selId) continue;
      items.push({ sat, st });
    }
    items.sort((a, b) => (b.st.mag ?? 99) - (a.st.mag ?? 99)); // brightest on top
    const drawn = [];
    let trails = 0;
    ctx.lineCap = 'round';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (const { sat, st } of items) {
      const p = project(st.az, st.alt);
      if (!p) continue;
      const [x, y] = p;
      if (x < -30 || y < -30 || x > view.width + 30 || y > view.height + 30) continue;
      const selected = sat.id === selId;
      const bright = st.visible && st.mag <= BRIGHT_MAG;
      if ((bright && trails < 10) || selected) {
        trails++;
        drawTrail(ctx, project, sat, obs, ms, st.visible);
      }
      if (st.visible) {
        const r = Math.max(1.7, Math.min(7, 2.4 + (3 - st.mag) * 0.8));
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = '#9fdcff';
        ctx.beginPath(); ctx.arc(x, y, r * 2.2, 0, 6.2832); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#e8f6ff';
        ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
        if (sat.kind !== 'other' && sat.kind !== 'rocket' ? true : st.mag < 1.5 || selected) label(ctx, x, y, r, shortName(sat), 1);
      } else {
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = '#8c9bc8';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(x, y, 3, 0, 6.2832); ctx.stroke();
        ctx.globalAlpha = 1;
        if (selected || sat.kind === 'iss') label(ctx, x, y, 3, `${shortName(sat)} (${st.sunlit ? 'de día' : 'en sombra'})`, 0.6);
      }
      drawn.push({ x, y, sat, st });
    }
    S.drawn = drawn;
    const dt = performance.now() - t0;
    const k = S.stats;
    k.frames++;
    k.avgMs += (dt - k.avgMs) * 0.05;
    k.maxMs = Math.max(dt, k.frames < 30 ? 0 : k.maxMs * 0.995);
    k.lastN = drawn.length;
  }

  function label(ctx, x, y, r, text, alpha) {
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(5,8,18,0.85)';
    ctx.strokeText(text, x + r + 6, y);
    ctx.fillStyle = '#cfeaff';
    ctx.fillText(text, x + r + 6, y);
    ctx.globalAlpha = 1;
  }

  function drawTrail(ctx, project, sat, obs, ms, lit) {
    const draw = (from, to, alpha) => {
      ctx.beginPath();
      let started = false;
      for (let o = from; o <= to; o += 10) {
        const st = satAt(sat, obs, makeCtx(ms + o * 1000, obs, S.sunTrack));
        if (!st || st.alt < 0) { started = false; continue; }
        const p = project(st.az, st.alt);
        if (!p) { started = false; continue; }
        if (started) ctx.lineTo(p[0], p[1]); else { ctx.moveTo(p[0], p[1]); started = true; }
      }
      ctx.globalAlpha = alpha;
      ctx.stroke();
    };
    ctx.strokeStyle = lit ? '#bfe6ff' : '#8c9bc8';
    ctx.lineWidth = 1.4;
    draw(-60, 0, 0.25);
    draw(0, 60, 0.6);
    ctx.globalAlpha = 1;
  }

  function hitTest(x, y) {
    let best = null;
    for (const d of S.drawn) {
      const dist = Math.hypot(d.x - x, d.y - y);
      if (dist < 34 && (!best || dist < best.dist)) best = { d, dist };
    }
    if (!best) return null;
    return { descriptor: descFor(best.d.sat, best.d.st), dist: best.dist, bonus: best.d.st.visible ? 8 : 0 };
  }

  app.registerLayer({ id: 'satellites', order: 70, animated: true, draw: drawLayer, hitTest });

  // ------------------------------------------------------------------ info card
  app.registerInfoProvider((d) => {
    if (d.type !== 'satellite') return null;
    const sat = S.byId.get(d.id);
    if (!sat) return null;
    const ms = nowMs();
    const c = makeCtx(ms, getObs(), S.sunTrack);
    const st = satAt(sat, getObs(), c);
    const out = [{ title: 'Qué es', body: KIND_BLURB[sat.kind] || KIND_BLURB.other }];
    if (!st) return out;
    const hs = heightSpeed(st, c);
    out.push({
      title: 'Ahora mismo',
      body: `Altura sobre la Tierra: ${Math.round(hs.height)} km. Velocidad: ${Math.round(hs.speed * 3600).toLocaleString('es-AR')} km/h. Distancia a vos: ${Math.round(st.range).toLocaleString('es-AR')} km.`,
    });
    const sunWhy = 'Los satélites no tienen luz propia: se ven porque reflejan el Sol, como la Luna. Por eso solo se los ve de noche (o antes del amanecer) y mientras el Sol todavía los ilumina, aunque a vos ya te oscureció.';
    if (st.sunlit) {
      out.push({
        title: 'Iluminado por el Sol',
        body: `Sí, le está dando el Sol. Brillo estimado: ${magText(st.mag)}, ${brightnessWords(st.mag)}. ${st.visible ? '' : reasonText(st.reason, st)} ${sunWhy}`.replace(/\s+/g, ' '),
      });
    } else {
      out.push({ title: 'En la sombra de la Tierra', body: `Ahora la Tierra le tapa el Sol, así que no se ve aunque esté sobre tu cabeza. ${sunWhy}` });
    }
    const box = el('div');
    const next = upcoming().filter((p) => p.id === sat.id)[0];
    if (next) {
      box.append(el('p', '', `${whenLabel(new Date(next.visStart))} (${countdown(next.visStart - Date.now(), next.visEnd - Date.now())}). ${passSummary(next)}`));
      const b = button('Ir a ese momento', 'btn small', () => jumpToPass(next));
      b.style.width = '100%';
      box.append(b);
    } else if (S.passStatus === 'loading') {
      box.append(el('p', '', 'Calculando los próximos pasos…'));
    } else if (S.passStatus === 'ready') {
      box.append(el('p', '', `No tiene pasos visibles desde tu casa en los próximos ${DAYS_AHEAD} días.`));
    }
    out.push({ title: 'Próximo paso visible', body: box });
    if (!app.isLive) {
      const b = button('Volver a ahora', 'btn small primary', () => app.goLive());
      b.style.width = '100%';
      out.push(b);
    }
    return out;
  });

  // ------------------------------------------------------------------ navigation helpers
  function jumpToPass(p) {
    const sat = S.byId.get(p.id);
    if (!sat) return;
    app.setDate(new Date(p.visStart), { live: false });
    app.goTo(descFor(sat, stateOf(sat, p.visStart)));
  }

  function visibleNow(ms = nowMs()) {
    const obs = getObs();
    const c = makeCtx(ms, obs, S.sunTrack);
    const out = [];
    for (const sat of S.sats) {
      const st = satAt(sat, obs, c);
      if (st && st.visible) out.push({ sat, st });
    }
    return out.sort((a, b) => a.st.mag - b.st.mag);
  }

  // ------------------------------------------------------------------ panel
  let passLimit = 4;

  // Short list: the next ISS/Tiangong pass first, then the brightest upcoming ones (by time).
  function selectPasses(limit) {
    const list = upcoming().filter((p) => p.kind === 'iss' || p.kind === 'css' || p.peakMag <= BRIGHT_MAG);
    const first = list.find((p) => p.kind === 'iss') || list.find((p) => p.kind === 'css');
    const rest = list.filter((p) => p !== first).sort((a, b) => a.peakMag - b.peakMag).slice(0, limit - (first ? 1 : 0)).sort((a, b) => a.start - b.start);
    return first ? [first, ...rest] : rest;
  }

  function passRow(p) {
    const row = el('div', 'ev-item');
    const main = el('button', 'ev-main');
    main.type = 'button';
    const t1 = el('span', 'ev-t1');
    const t2 = el('span', 'ev-t2');
    const t3 = el('span', 'ev-t2');
    main.append(t1, t2, t3);
    const sat = S.byId.get(p.id);
    const fill = () => {
      const now = Date.now();
      t1.textContent = `${sat ? shortName(sat) : p.friendly} · ${whenLabel(new Date(p.visStart))}`;
      t2.textContent = `${countdown(p.visStart - now, p.visEnd - now)} · de ${dir8(p.visStartAz)} a ${dir8(p.visEndAz)} · llega a ${Math.round(p.maxVisAlt)}° (${altWords(p.maxVisAlt)})`;
      t3.textContent = `Brillo ${magText(p.peakMag)}: ${brightnessWords(p.peakMag)}. ${p.entersShadow ? 'Se apaga en la sombra de la Tierra.' : ''}${p.startsInShadow ? ' Aparece al salir de la sombra.' : ''}`.trim();
    };
    fill();
    main.addEventListener('click', () => jumpToPass(p));
    row.append(main);
    row.refresh = fill;
    return row;
  }

  function renderSats(box) {
    const cleanups = [];
    const status = el('p', 'ev-note');
    const banner = el('div');
    const nowSec = el('div', 'ev-sec');
    nowSec.append(el('h3', '', 'En el cielo ahora'));
    const nowList = el('div');
    nowSec.append(nowList);
    const passSec = el('div', 'ev-sec');
    passSec.append(el('h3', '', 'Próximos pasos desde tu casa'));
    const passList = el('div');
    passSec.append(passList);

    const explain = el('details', 'ev-details');
    explain.append(el('summary', '', '¿Por qué solo se ven al anochecer o al amanecer?'));
    explain.append(
      el('p', '', 'Los satélites no tienen luz: son como espejos que reflejan el Sol. De día el cielo es tan claro que no los vemos. En plena noche, a esa altura (unos 400 km) el Sol ya no los ilumina porque la Tierra les hace sombra.'),
      el('p', '', 'La mejor hora es entre 1 y 2 horas después de que se pone el Sol, o antes de que salga: en tu casa ya está oscuro, pero allá arriba todavía hay sol. Los pasos de esta lista ya tienen en cuenta todo eso, y los brillos son aproximados.'),
    );

    const toggles = el('div', 'ev-sec');
    const mkToggle = (key, text, def) => {
      const lab = el('label', 'ev-toggle');
      const inp = el('input');
      inp.type = 'checkbox';
      inp.checked = def ? app.settings[key] !== false : app.settings[key] === true;
      inp.addEventListener('change', () => { app.settings[key] = inp.checked; });
      lab.append(inp, el('span', '', text));
      return lab;
    };
    toggles.append(
      mkToggle('showSatellites', 'Mostrar satélites en el cielo', true),
      mkToggle('showHiddenSats', 'Mostrar también los que están en sombra o de día (atenuados)', false),
    );
    const tleInfo = el('p', 'ev-note');

    const more = el('details', 'ev-details');
    more.append(el('summary', '', 'Más'));
    const moreBtn = button('Ver más pasos', 'btn small', () => { passLimit = passLimit === 4 ? 14 : 4; moreBtn.textContent = passLimit === 4 ? 'Ver más pasos' : 'Ver menos pasos'; paintPasses(); });
    more.append(moreBtn, explain, toggles, tleInfo);
    box.append(status, banner, nowSec, passSec, more);

    function paintStatus() {
      banner.replaceChildren();
      if (!app.isLive) {
        const b = el('div', 'ev-banner');
        b.append(el('span', '', `Estás viendo el cielo de ${whenLabel(app.date)}.`), button('Volver a ahora', 'btn primary', () => { app.goLive(); paintAll(); }));
        banner.append(b);
      }
      const t = S.tle;
      if (!t) status.textContent = 'Cargando los datos de órbitas…';
      else if (t.error) status.textContent = 'No pude bajar los datos de órbitas y no hay copia guardada. Probá de nuevo con internet.';
      else {
        const age = (Date.now() - t.fetchedAt) / 3600000;
        status.textContent = `${S.sats.length} satélites conocidos. Datos de CelesTrak de hace ${age < 1.5 ? 'menos de 2 horas' : `${Math.round(age)} h`}${t.source === 'cache' ? ' (copia guardada: no hay conexión)' : ''}.`;
      }
      const iss = S.sats.find((s) => s.kind === 'iss');
      tleInfo.textContent = iss
        ? `Las órbitas de la ISS se midieron hace ${Math.max(0, Math.round((Date.now() - iss.epochMs) / 3600000))} h. Cuanto más viejo el dato, menos exacta la hora (el error crece unos minutos por semana).`
        : '';
    }

    const nowRows = new Map();
    function paintNow() {
      const list = S.sats.length ? visibleNow().filter((v) => v.st.mag <= BRIGHT_MAG).slice(0, 4) : [];
      const sig = list.map((v) => v.sat.id).join(',');
      if (sig !== nowList.dataset.sig) {
        nowList.dataset.sig = sig;
        nowList.replaceChildren();
        nowRows.clear();
        if (!list.length) {
          const t = nowList.appendChild(el('p', 'ev-note'));
          const c = S.sats.length ? makeCtx(nowMs(), getObs(), S.sunTrack) : null;
          t.textContent = !c ? '…'
            : c.sunAlt >= -6
              ? 'Ahora hay demasiada luz de día (o de crepúsculo) para ver satélites. Mirá la lista de abajo: ya tiene los próximos momentos buenos.'
              : 'En este momento no hay ningún satélite visible sobre el horizonte. Los pasos de abajo te dicen cuándo salir.';
        }
        for (const { sat, st } of list) {
          const row = el('div', 'ev-item');
          const main = el('button', 'ev-main');
          main.type = 'button';
          const a = el('span', 'ev-t1', shortName(sat));
          const b = el('span', 'ev-t2');
          main.append(a, b);
          main.addEventListener('click', () => app.goTo(descFor(sat, stateOf(sat, nowMs()))));
          row.append(main);
          nowList.append(row);
          nowRows.set(sat.id, { b, sat });
        }
      }
      for (const { sat, st } of list) {
        const r = nowRows.get(sat.id);
        if (r) r.b.textContent = `${magText(st.mag)} · ${Math.round(st.alt)}° de altura, hacia el ${dir8(st.az)} · ${brightnessWords(st.mag)}`;
      }
    }

    let rows = [];
    function paintPasses() {
      passList.replaceChildren();
      rows = [];
      if (S.passStatus === 'loading' || S.passStatus === 'idle') {
        passList.append(el('p', 'ev-note', 'Calculando los próximos pasos desde tu ubicación… (la app sigue funcionando).'));
        const bar = el('div', 'ev-bar');
        const i = el('i');
        i.style.width = `${Math.round(S.passProgress * 100)}%`;
        bar.append(i);
        passList.append(bar);
        if (S.passStatus === 'loading') bar.dataset.progress = '1';
        return;
      }
      if (S.passStatus === 'error') { passList.append(el('p', 'ev-note', 'No pude calcular pasos sin los datos de órbitas.')); return; }
      const list = selectPasses(passLimit);
      if (!list.length) {
        passList.append(el('p', 'ev-note', `No hay pasos visibles en los próximos ${DAYS_AHEAD} días con brillo suficiente.`));
        return;
      }
      for (const p of list) { const r = passRow(p); rows.push(r); passList.append(r); }
      passList.append(el('p', 'ev-note', 'Tocá un paso para viajar a ese momento y ver dónde va a estar.'));
    }

    function paintAll() { paintStatus(); paintNow(); paintPasses(); }
    paintAll();
    const onPasses = () => { paintStatus(); paintPasses(); };
    const onProgress = () => {
      const bar = passList.querySelector('.ev-bar > i');
      if (bar) bar.style.width = `${Math.round(S.passProgress * 100)}%`;
    };
    const onData = () => { paintAll(); };
    app.on('satellites:passes', onPasses);
    app.on('satellites:progress', onProgress);
    app.on('satellites:data', onData);
    app.on('time', paintStatus);
    const timer = setInterval(() => { paintNow(); rows.forEach((r) => r.refresh()); }, 2500);
    cleanups.push(() => {
      app.off('satellites:passes', onPasses);
      app.off('satellites:progress', onProgress);
      app.off('satellites:data', onData);
      app.off('time', paintStatus);
      clearInterval(timer);
    });
    return () => cleanups.forEach((f) => f());
  }

  app.registerPanel({
    id: 'satellites',
    title: 'Satélites y meteoros',
    tabTitle: 'Satélites',
    icon: 'sat',
    order: 30,
    render(container) {
      injectStyles();
      const tabs = [{ id: 'sats', label: 'Satélites', render: renderSats }, ...events.tabs];
      const bar = el('div', 'ev-seg');
      const body = el('div');
      let cleanup = null;
      const buttons = new Map();
      const show = (id) => {
        const tab = tabs.find((t) => t.id === id) || tabs[0];
        if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
        body.replaceChildren();
        events.active = tab.id;
        for (const [k, b] of buttons) b.classList.toggle('on', k === tab.id);
        try { cleanup = tab.render(body, app) || null; } catch (err) { console.error(err); body.append(el('p', 'ev-note', 'No pude mostrar esta parte.')); }
      };
      for (const t of tabs) {
        const b = button(t.label, '', () => show(t.id));
        buttons.set(t.id, b);
        bar.append(b);
      }
      if (tabs.length > 1) container.append(bar);
      container.append(body);
      show(events.active);
      return () => { if (cleanup) cleanup(); };
    },
  });

  // ------------------------------------------------------------------ "Esta noche"
  const timeWords = (ms) => {
    const d = new Date(ms);
    const day = whenLabel(d).split(' ')[0];
    const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    return day === 'hoy' || day === 'mañana' ? `${day} a las ${hm}` : `el ${whenLabel(d)}`;
  };
  const withTimeout = (promise, ms) => Promise.race([promise, new Promise((r) => setTimeout(r, ms))]);

  (app.tonightProviders ||= []).push(async () => {
    try {
      await withTimeout(tleReady, 4000);
      await withTimeout(passReady, 6000);
      const items = [];
      const now = Date.now();
      const soon = upcoming().filter((p) => p.visStart - now < 14 * 3600000);
      const star = soon.find((p) => p.kind === 'iss' || p.kind === 'css') || soon.filter((p) => p.peakMag <= 2).sort((a, b) => a.start - b.start)[0];
      if (star) {
        const sat = S.byId.get(star.id);
        const mins = Math.max(1, Math.round((star.visEnd - star.visStart) / 60000));
        items.push({
          id: star.kind === 'iss' ? 'iss-next' : 'sat-next',
          priority: star.visStart - now < 3 * 3600000 ? 85 : 65,
          icon: 'sat',
          title: `${subjectName(sat)} pasa ${timeWords(star.visStart)}`,
          text: `Aparece por el ${dir8(star.visStartAz)}, sube hasta ${Math.round(star.maxVisAlt)}° (${altWords(star.maxVisAlt)}) y se va por el ${dir8(star.visEndAz)}. Brillo ${magText(star.peakMag)}: ${brightnessWords(star.peakMag)}. Se ve unos ${mins} min.`,
          action: { label: 'Ver los pasos', panel: 'satellites' },
        });
      }
      const vis = S.sats.length ? visibleNow().filter((v) => v.st.mag <= BRIGHT_MAG) : [];
      if (vis.length) {
        const top = vis[0];
        items.push({
          id: 'sats-now',
          priority: 75,
          icon: 'sat',
          title: vis.length === 1 ? `Ahora se ve: ${shortName(top.sat)}` : `Ahora se ven ${vis.length} satélites`,
          text: `${subjectName(top.sat)} está a ${Math.round(top.st.alt)}° de altura, hacia el ${dir8(top.st.az)}, ${brightnessWords(top.st.mag)}.`,
          action: { label: 'Ver dónde', descriptor: descFor(top.sat, top.st) },
        });
      }
      return items;
    } catch (err) {
      console.error('satellite tonight provider failed:', err);
      return [];
    }
  });

  // handy for tests and the console
  app.satellites = {
    stats: S.stats,
    state: S,
    stateOf,
    visibleNow,
    upcoming,
    descFor,
    jumpToPass,
    ready: () => Promise.all([tleReady, passReady]),
  };
}
