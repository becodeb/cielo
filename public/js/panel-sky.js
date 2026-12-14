// "Cielo" panel: time travel, layer toggles, magnitude limit and home location.
import { timeLabel, fmtLatLon } from './format.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const TOGGLES = [
  ['showConstellations', 'Constelaciones y nombres'],
  ['showStarNames', 'Nombres de estrellas'],
  ['showPlanets', 'Planetas'],
  ['showMilkyWay', 'Vía Láctea'],
  ['showGrid', 'Cuadrícula (altura y acimut)'],
  ['showGround', 'Suelo (horizonte)'],
  ['realisticSky', 'Cielo realista (el crepúsculo apaga estrellas)'],
  ['redMode', 'Modo rojo (cuida la vista de noche)'],
];

export function registerSkyPanel(app) {
  app.registerPanel({
    id: 'sky',
    title: 'Cielo',
    icon: 'sky',
    order: 10,
    render(box) {
      const offs = [];
      const sec = (title) => {
        const s = el('section', 'sec');
        s.append(el('h3', '', title));
        box.append(s);
        return s;
      };

      // ---- time
      const t = sec('Hora');
      const label = el('div', 'time-big');
      const slider = el('input');
      slider.type = 'range';
      slider.min = '-1440'; slider.max = '1440'; slider.step = '5';
      slider.setAttribute('aria-label', 'Moverse en el tiempo (minutos)');
      const row = el('div', 'btn-row');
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

      // ---- limiting magnitude
      const m = sec('Estrellas que se ven');
      const mv = el('div', 'time-big');
      const ms = el('input');
      ms.type = 'range'; ms.min = '2'; ms.max = '7.5'; ms.step = '0.1';
      ms.setAttribute('aria-label', 'Magnitud límite');
      const syncMag = () => {
        ms.value = String(app.settings.limitMag);
        mv.textContent = `Hasta magnitud ${Number(app.settings.limitMag).toFixed(1)}`;
      };
      ms.addEventListener('input', () => { app.settings.limitMag = Number(ms.value); });
      m.append(mv, ms, el('p', 'hint-text', 'Número más alto = más estrellas débiles. Desde la ciudad se ve hasta ~4; en el campo, ~6,5.'));
      offs.push(app.on('settings', ({ key }) => { if (key === 'limitMag') syncMag(); }));
      syncMag();

      // ---- toggles
      const v = sec('Qué mostrar');
      for (const [key, text] of TOGGLES) {
        const lab = el('label', 'toggle');
        const cb = el('input');
        cb.type = 'checkbox';
        cb.checked = Boolean(app.settings[key]);
        cb.addEventListener('change', () => { app.settings[key] = cb.checked; });
        lab.append(cb, el('span', '', text));
        v.append(lab);
      }

      // ---- location
      const l = sec('Mi lugar');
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
      const c = sec('Brújula del modo AR');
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
