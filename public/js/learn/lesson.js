// Lesson view: highlights the constellation in the sky and teaches it in four short blocks.
import { el, button, para, fmtMagEs } from './dom.js';
import { heading } from './nav.js';
import { LESSONS } from '../../data/learn/constellations.js';
import { figure, figureHorizontal } from './figure.js';
import { mark, statusOf, pathOrder } from './progress.js';
import { compassPoint } from '../format.js';
import { temporarily } from './override.js';

export function lessonView(nav, code) {
  const { app, box, hl } = nav;
  const cat = app.catalog;
  const L = LESSONS[code];
  const con = cat.constellations.get(code);
  mark(code, 'seen');
  const restore = temporarily(app, { showStarNames: false }); // the lesson draws its own labels

  box.append(nav.back());
  box.append(el('h2', 'l-title', con.es));
  box.append(para(L.figure, 'l-sub'));

  hl.setFocus({ code, lines: true, labels: true, dim: true });
  setTimeout(() => hl.frameConstellation(code), 60);

  const where = para('');
  const found = button('', null, 'btn primary');
  const paint = () => {
    const fig = figure(cat, code);
    const h = figureHorizontal(fig, app.date, app.location.lat, app.location.lon);
    if (h.alt > 3) where.textContent = `Ahora está ${Math.round(h.alt)}° sobre el horizonte, hacia el ${compassPoint(h.az)}.`;
    else where.textContent = `Ahora está bajo el horizonte. Mejor época: ${L.best}`;
    const done = statusOf(code) === 'encontrada' || statusOf(code) === 'aprobada';
    found.disabled = h.alt <= 3 && !done;
    found.textContent = done ? '✓ Ya la encontraste en el cielo' : h.alt > 3 ? '¡La encontré en el cielo!' : 'Cuando esté sobre el horizonte podés marcarla';
  };
  found.addEventListener('click', () => { mark(code, 'found'); app.toast(`¡Muy bien! Encontraste ${con.es}.`); paint(); });
  paint();
  box.append(where, para(`Mejor época: ${L.best}`, 'l-note'));

  const block = (title, text) => { box.append(el('h4', 'l-h4', title), para(text)); };
  block('La historia', L.myth);
  if (L.indig) block('Otras miradas', L.indig);
  block('Cómo encontrarla', L.how);

  box.append(el('h4', 'l-h4', 'Estrellas principales'));
  const chips = el('div', 'l-chips');
  for (const hip of L.stars) {
    const i = cat.hipIndex.get(hip);
    const b = button(`${cat.starName(i)} · ${fmtMagEs(cat.mag[i])}`, () => {
      hl.setRing({ index: i, label: cat.starName(i) });
      hl.frameStar(i, Math.max(45, hl.state.focus ? figure(cat, code).extent * 3 : 50));
    }, 'btn chip');
    chips.append(b);
  }
  box.append(chips);
  block('Un consejo', L.tip);

  box.append(found);
  box.append(button('Ponerme a prueba', () => nav.show('quiz', { forceCode: code }), 'btn'));
  const order = pathOrder(app).map((o) => o.code);
  const nextCode = order[(order.indexOf(code) + 1) % order.length];
  box.append(button(`Siguiente: ${cat.constellations.get(nextCode).es}`, () => nav.show('lesson', nextCode), 'btn ghost'));
  return restore;
}
