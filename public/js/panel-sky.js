// "Cielo" panel: what a beginner needs on top (match the stars to the real sky, constellations,
// red mode) and everything else folded into "Ajustes avanzados".
import { timeLabel, fmtLatLon } from './format.js';
import { nudgeLimit, setShowAll, describeLimit, DEFAULT_HOME_LIMIT } from './learn/magnitude.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const MORE_TOGGLES = [
  ['showStarNames', 'Nombres de estrellas'],
  ['showPlanets', 'Planetas'],
  ['showMilkyWay', 'Vía Láctea'],
  ['showGrid', 'Cuadrícula (altura y acimut)'],
  ['showGround', 'Suelo (horizonte)'],
  ['realisticSky', 'Cielo realista (el crepúsculo apaga estrellas)'],
];

const fmtLimit = (v) => Number(v).toFixed(1).replace('.', ',');

let wantAdvanced = false;
/** Open the Cielo panel with the advanced settings (time, place) already unfolded. */
export function openSkySettings(app) {
  wantAdvanced = true;
  app.openPanel('sky');
}

export function registerSkyPanel(app) {
  app.registerPanel({
    id: 'sky',
    title: 'Cielo',
    icon: 'sky',
    order: 10,
    render(box) {
      const offs = [];
      const openAdvanced = wantAdvanced;
      wantAdvanced = false;
      const sec = (title, parent = box) => {
        const s = el('section', 'sec');
        if (title) s.append(el('h3', '', title));
        parent.append(s);
        return s;
      };
      const toggle = (parent, key, text) => {
        const lab = el('label', 'toggle');
        const cb = el('input');
        cb.type = 'checkbox';
        cb.checked = Boolean(app.settings[key]);
        cb.addEventListener('change', () => { app.settings[key] = cb.checked; });
        offs.push(app.on('settings', ({ key: k }) => { if (k === key) cb.checked = Boolean(app.settings[key]); }));
        lab.append(cb, el('span', '', text));
        parent.append(lab);
      };

      // ---- match the app to the real sky
      const m = sec('Que la app muestre lo mismo que ves');
      const line = el('div', 'time-big');
      const adj = el('div', 'btn-row');
      const mkAdj = (text, dir) => {
        const b = el('button', 'btn small', text);
        b.type = 'button';
        b.addEventListener('click', () => nudgeLimit(app, dir));
        adj.append(b);
      };
      mkAdj('Veo menos estrellas', -1);
      mkAdj('Veo más estrellas', +1);
      const showAll = el('label', 'toggle');
      const showAllCb = el('input');
      showAllCb.type = 'checkbox';
      showAllCb.addEventListener('change', () => setShowAll(app, showAllCb.checked));
      showAll.append(showAllCb, el('span', '', 'Mostrar todas las estrellas'));
      const test = el('button', 'btn', 'Hacer el test de mi cielo');
      test.type = 'button';
      test.addEventListener('click', () => app.learn?.openMagTest());
      test.hidden = !app.learn;
      m.append(line, adj, showAll, el('p', 'hint-text', 'Mirá el cielo y compará. Si ves estrellas que la app no muestra, tocá “Veo más”; si la app muestra de más, “Veo menos”.'), test);
      const syncMag = () => {
        const lim = app.settings.homeLimitMag ?? DEFAULT_HOME_LIMIT;
        showAllCb.checked = Boolean(app.settings.showAllStars);
        line.textContent = app.settings.showAllStars ? 'Todas las estrellas (hasta magnitud 6)' : `Hasta magnitud ${fmtLimit(lim)} · ${describeLimit(lim).title.toLowerCase()}`;
      };
      offs.push(app.on('settings', ({ key }) => { if (key === 'homeLimitMag' || key === 'showAllStars' || key === 'limitMag') syncMag(); }));
      syncMag();

      // ---- the two things most people toggle
      const v = sec('Qué mostrar');
      toggle(v, 'showConstellations', 'Líneas y nombres de constelaciones');
      toggle(v, 'redMode', 'Modo rojo (cuida la vista de noche)');

      // ---- everything else
      const adv = el('details', 'l-details adv');
      adv.open = openAdvanced;
      adv.append(el('summary', '', 'Ajustes avanzados'));
      box.append(adv);

      // time
      const t = sec('Hora', adv);
      const label = el('div', 'time-big');
      const slider = el('input');
      slider.type = 'range';
      slider.min = '-1440'; slider.max = '1440'; slider.step = '5';
      slider.setAttribute('aria-label', 'Moverse en el tiempo (minutos)');
      const row = el('div', 'btn-row tight');
      const mk = (text, fn) => {
        const b = el('button', 'btn small', text);
        b.type = 'button';
        b.addEventListener('click', fn);
        row.append(b);
        return b;
      };
      mk('−1 día', () => app.shiftTime(-86400000));
      mk('−1 h', () => app.shiftTime(-3600000));
      const now = mk('Ahora', () => app.goLive());
      now.classList.add('primary');
      mk('+1 h', () => app.shiftTime(3600000));
      mk('+1 día', () => app.shiftTime(86400000));
      t.append(label, slider, row);
      const syncTime = () => {
        const { date, live } = app.state;
        label.textContent = timeLabel(date, live);
        const mins = Math.round((date.getTime() - Date.now()) / 60000);
        slider.value = String(Math.max(-1440, Math.min(1440, mins)));
        now.disabled = live;
      };
      slider.addEventListener('input', () => app.setDate(new Date(Date.now() + Number(slider.value) * 60000), { live: false }));
      offs.push(app.on('time', syncTime));
      syncTime();

      // more layers
      const lay = sec('Más capas', adv);
      for (const [key, text] of MORE_TOGGLES) toggle(lay, key, text);

      // ---- location
      const l = sec('Mi lugar', adv);
      const cur = el('div', 'time-big');
      const msg = el('p', 'hint-text');
      const syncLoc = () => {
        const loc = app.location;
        cur.textContent = `${loc.name} · ${fmtLatLon(loc.lat, loc.lon)}`;
      };
      const gps = el('button', 'btn', 'Usar mi ubicación');
      gps.type = 'button';
      gps.addEventListener('click', async () => {
        msg.textContent = 'Buscando…';
        try {
          const p = await app.locate();
          app.setLocation({ name: 'Casa', ...p });
          msg.textContent = 'Listo, guardé tu casa.';
        } catch (err) { msg.textContent = err.message; }
      });
      const form = el('form', 'loc-form');
      const field = (labelText, type, value, attrs = {}) => {
        const w = el('label', 'field');
        w.append(el('span', '', labelText));
        const i = el('input');
        i.type = type; i.value = value;
        Object.assign(i, attrs);
        w.append(i);
        form.append(w);
        return i;
      };
      const name = field('Nombre', 'text', 'Casa');
      const lat = field('Latitud (sur = negativo)', 'text', String(app.location.lat), { inputMode: 'decimal' });
      const lon = field('Longitud (oeste = negativo)', 'text', String(app.location.lon), { inputMode: 'decimal' });
      const save = el('button', 'btn', 'Guardar como Casa');
      save.type = 'submit';
      form.append(save);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        try {
          app.setLocation({ name: name.value.trim() || 'Casa', lat: parseFloat(lat.value.replace(',', '.')), lon: parseFloat(lon.value.replace(',', '.')) });
          msg.textContent = 'Guardado.';
        } catch (err) { msg.textContent = err.message; }
      });
      l.append(cur, gps, form, msg);
      offs.push(app.on('location', () => { syncLoc(); lat.value = String(app.location.lat); lon.value = String(app.location.lon); }));
      syncLoc();

      // ---- compass (AR)
      const c = sec('Brújula del modo AR', adv);
      const dmsg = el('p', 'hint-text');
      const auto = el('label', 'toggle');
      const acb = el('input');
      acb.type = 'checkbox';
      acb.checked = app.settings.declination === 'auto';
      auto.append(acb, el('span', '', 'Calcular la declinación magnética según mi lugar'));
      const dec = el('input');
      dec.type = 'text';
      dec.inputMode = 'decimal';
      dec.value = app.settings.declination === 'auto' ? '' : String(app.settings.declination);
      const decWrap = el('label', 'field');
      decWrap.append(el('span', '', 'Declinación (grados, oeste negativo)'), dec);
      const syncDec = () => {
        const est = app.ar.declination();
        dec.disabled = acb.checked;
        decWrap.hidden = acb.checked;
        dmsg.textContent = `La brújula del celu apunta al norte magnético; el cielo se ordena con el norte verdadero. En tu lugar la diferencia es de unos ${est.toFixed(1).replace('.', ',')}° (estimación, ±3°). Para calibrar, movelo haciendo un 8 en el aire.`;
      };
      acb.addEventListener('change', () => {
        app.settings.declination = acb.checked ? 'auto' : (Number.isFinite(parseFloat(dec.value)) ? parseFloat(dec.value) : app.ar.declination());
        if (!acb.checked) dec.value = String(app.settings.declination);
        syncDec();
      });
      dec.addEventListener('change', () => {
        const v = parseFloat(dec.value.replace(',', '.'));
        if (Number.isFinite(v)) { app.settings.declination = v; syncDec(); }
      });
      c.append(auto, decWrap, dmsg);
      offs.push(app.on('location', syncDec));
      syncDec();

      return () => offs.forEach((off) => off());
    },
  });
}
