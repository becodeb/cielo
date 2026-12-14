// "Esta noche": a proactive, compact panel. Items from other modules arrive through
// app.tonightProviders (async (app) => [{id, priority, icon, title, text, action?}]).
import { el, button, para, fmtNum, fmtMagEs } from './dom.js';
import { store } from './store.js';
import { brightestStarNow, factOfDay, greeting, moonReport, nightWindow, referenceTime, visiblePlanets, wellPlaced, conAlt, clock, sunEvents } from './skynow.js';
import { pickMission } from './missions.js';
import { nudgeLimit, describeLimit, DEFAULT_HOME_LIMIT, starAlt } from './magnitude.js';
import { compassPoint } from '../format.js';
import { LESSONS } from '../../data/learn/constellations.js';

const dirText = (alt, az) => `hacia el ${compassPoint(az)}, a ${Math.round(alt)}° de altura`;

function ownItems(app) {
  const { lat, lon } = app.location;
  const date = app.date;
  const cat = app.catalog;
  const items = [];
  const ev = sunEvents(date, lat, lon);
  const isDay = ev.sunAlt > -6;
  const ref = referenceTime(date, lat, lon);

  // ---- onboarding: match the app to the real sky
  if (!store.get('magDone', false) && !store.get('magSkip', false)) {
    items.push({
      id: 'mag-onboarding', priority: 100, title: 'Hagamos que la app muestre lo mismo que ves vos',
      text: 'En 1 o 2 minutos ajustamos cuántas estrellas se ven en tu cielo, así reconocés en la app lo que ves arriba.',
      actions: [{ label: 'Empezar', primary: true, run: (a) => a.learn.openMagTest() }, { label: 'Ahora no', run: () => { store.set('magSkip', true); } }],
    });
  }

  // ---- summary
  const moon = moonReport(date, lat, lon);
  const dusk = ev.sunset ? `El Sol se pone a las ${clock(ev.sunset)}` : '';
  const dark = ev.dark ? ` y oscurece del todo a eso de las ${clock(ev.dark)}` : '';
  items.push({
    id: 'summary', priority: 95, title: `${greeting(date)}. Esta noche`,
    text: `${dusk}${dark}${dusk ? '. ' : ''}${moon.name} (${moon.pct}% iluminada). ${moon.bother}`,
  });

  // ---- brightest star
  const b = brightestStarNow(cat, ref, lat, lon, 10);
  if (b) {
    const desc = app.sky.describe({ type: 'star', index: b.index });
    const when = isDay ? `Cuando oscurezca (${clock(ref)}) la más brillante será` : 'La estrella más brillante ahora es';
    items.push({
      id: 'brightest', priority: 90, title: `${when} ${cat.starName(b.index)}`,
      text: `Magnitud ${fmtMagEs(cat.mag[b.index])}. Apuntá el celu ${dirText(b.alt, b.az)}.`,
      actions: [{ label: `Ubicar ${cat.starName(b.index)}`, primary: true, run: (a) => a.goTo({ ...desc, ...(isDay ? {} : {}) }) }],
    });
  }

  // ---- mission
  const ps = visiblePlanets(date, lat, lon);
  const mctx = {
    conAlt: (code) => conAlt(cat, code, ref, lat, lon),
    starAlt: (hip) => { const i = cat.hipIndex.get(hip); return starAlt(cat, i, ref, lat, lon).alt; },
    dso: (id) => { const o = cat.dso.find((x) => x.id === id); return app.sky.locate({ type: 'dso', id: o.id })?.alt ?? -90; },
    planets: ps, moon: { alt: moon.alt, pct: moon.pct }, homeLimit: app.settings.homeLimitMag ?? DEFAULT_HOME_LIMIT,
  };
  const done = store.get('missionsDone', []);
  const mission = pickMission(mctx, done);
  const mActions = [];
  if (mission.target) {
    mActions.push({ label: 'Ubicar', primary: true, run: (a) => {
      const t = mission.target;
      const ref2 = t.type === 'star' ? { type: 'star', index: cat.hipIndex.get(t.hip) } : t;
      const d = a.sky.describe(ref2);
      if (d) a.goTo(d);
    } });
  }
  mActions.push({ label: '¡Listo, lo encontré!', run: (a) => {
    const d = new Set(store.get('missionsDone', []));
    if (mission.allDone) d.clear();
    d.add(mission.id);
    store.set('missionsDone', [...d]);
    a.toast('¡Muy bien! Misión cumplida.');
  } });
  items.push({ id: 'mission', priority: 85, title: 'Tu misión de esta noche', text: mission.text, actions: mActions });

  // ---- magnitude quick adjust
  items.push({ id: 'mag', priority: 70, title: 'Tu cielo', mag: true });

  // ---- planets
  items.push({
    id: 'planets', priority: 75, title: ps.length ? 'Planetas visibles esta noche' : 'Planetas esta noche',
    text: ps.length ? '' : 'No hay planetas brillantes en el cielo de la noche.',
    planets: ps,
  });

  // ---- constellations
  const wp = wellPlaced(cat, ref, lat, lon, 4);
  items.push({
    id: 'constellations', priority: 60, title: isDay ? `Para mirar apenas oscurezca (${clock(ref)})` : 'Constelaciones bien ubicadas ahora',
    constellations: wp,
  });

  // ---- fact of the day
  items.push({ id: 'fact', priority: 30, title: 'Dato del día', text: factOfDay(date) });
  return items;
}

async function providerItems(app) {
  const list = Array.isArray(app.tonightProviders) ? [...app.tonightProviders] : [];
  const out = [];
  await Promise.all(list.map(async (fn) => {
    try {
      const res = await fn(app);
      if (Array.isArray(res)) for (const it of res) if (it && (it.title || it.text)) out.push(it);
    } catch (err) {
      console.error('tonight provider failed:', err);
    }
  }));
  return out;
}

function renderItem(app, it, refresh) {
  const card = el('section', 'l-card');
  card.dataset.id = it.id;
  const head = el('div', 'l-card-head');
  if (it.icon && [...String(it.icon)].length <= 2) head.append(el('span', 'l-icon', it.icon)); // emoji only; panel icon names are not text
  head.append(el('h3', '', it.title));
  card.append(head);
  if (it.text) card.append(para(it.text));
  if (it.mag) {
    const lim = app.settings.homeLimitMag ?? DEFAULT_HOME_LIMIT;
    card.append(para(app.settings.showAllStars ? 'Mostrando todas las estrellas (hasta magnitud 6).' : `Mostrando estrellas hasta magnitud ${fmtNum(lim)} (${describeLimit(lim).title.toLowerCase()}).`));
    const row = el('div', 'btn-row');
    row.append(button('Veo menos estrellas', () => { nudgeLimit(app, -1); refresh(); }, 'btn small'), button('Veo más estrellas', () => { nudgeLimit(app, +1); refresh(); }, 'btn small'));
    card.append(row);
  }
  if (it.planets?.length) {
    for (const p of it.planets) {
      const b = button('', () => app.goTo(app.sky.describe({ type: 'planet', id: p.id })), 'btn l-row');
      b.append(el('strong', '', p.name), el('span', '', ` · mag ${fmtMagEs(p.mag)} · ${p.text}`));
      card.append(b);
    }
  }
  if (it.constellations?.length) {
    for (const w of it.constellations) {
      const c = app.catalog.constellations.get(w.code);
      const b = button('', () => app.goTo(app.sky.describe({ type: 'constellation', id: w.code })), 'btn l-row');
      b.append(el('strong', '', c.es), el('span', '', ` · ${LESSONS[w.code].figure}`));
      card.append(b);
    }
    card.append(button('Aprender estas constelaciones', () => app.openPanel('learn'), 'btn ghost'));
  }
  const acts = it.actions || (it.action ? [it.action] : []);
  if (acts.length) {
    const row = el('div', 'btn-row');
    for (const a of acts) {
      row.append(button(a.label, () => {
        if (a.run) a.run(app);
        else if (a.panel) app.openPanel(a.panel);
        else if (a.descriptor) app.goTo(a.descriptor);
        if (a.run) refresh(true);
      }, `btn small${a.primary ? ' primary' : ''}`));
    }
    card.append(row);
  }
  return card;
}

export function registerTonight(app) {
  app.registerPanel({
    id: 'tonight', title: 'Esta noche', order: 20,
    render(box) {
      let alive = true;
      let seq = 0;
      const list = el('div', 'l-list-box');
      box.append(list);
      async function refresh() {
        const mine = ++seq;
        let items = [];
        try { items = ownItems(app); } catch (err) { console.error('tonight failed:', err); }
        // First run: one clear step (match the app to your sky) before anything else.
        const onboarding = items.find((it) => it.id === 'mag-onboarding');
        const extra = onboarding ? [] : await providerItems(app);
        if (!alive || mine !== seq) return;
        items = onboarding ? [onboarding] : [...items, ...extra].sort((a, b) => (b.priority ?? 50) - (a.priority ?? 50));
        list.replaceChildren(...items.map((it) => renderItem(app, it, refresh)));
      }
      refresh();
      const offs = [app.on('location', refresh), app.on('time', refresh)];
      return () => { alive = false; offs.forEach((o) => o()); };
    },
  });
}
