// "Aprender" home: magnitude controls, the next lesson, play, and collapsible lists.
import { el, button, para, fmtNum } from './dom.js';
import { heading } from './nav.js';
import { nudgeLimit, setShowAll, describeLimit, DEFAULT_HOME_LIMIT } from './magnitude.js';
import { summary, statusOf, nextLesson, pathOrder } from './progress.js';
import { store } from './store.js';
import starsContent from '../../data/learn/stars.js';
import concepts from '../../data/learn/concepts.js';
import { LESSONS } from '../../data/learn/constellations.js';
import { fmtMagEs } from './dom.js';

const BADGE = { vista: 'vista', encontrada: 'encontrada en el cielo', aprobada: 'aprobada ★' };

export function homeView(nav) {
  const { app, box } = nav;

  // ---- Tu cielo (magnitude matching)
  const sky = el('section', 'l-card');
  const skyHead = el('div', 'l-card-head');
  skyHead.append(el('h3', '', 'Tu cielo'));
  const line = para('');
  const adj = el('div', 'btn-row');
  const paint = () => {
    const lim = app.settings.homeLimitMag ?? DEFAULT_HOME_LIMIT;
    line.textContent = app.settings.showAllStars
      ? 'Mostrando todas las estrellas (hasta magnitud 6).'
      : `Mostrando estrellas hasta magnitud ${fmtNum(lim)}: ${describeLimit(lim).title.toLowerCase()}.`;
    showAll.checked = Boolean(app.settings.showAllStars);
  };
  adj.append(button('Veo menos estrellas', () => { nudgeLimit(app, -1); paint(); }, 'btn small'), button('Veo más estrellas', () => { nudgeLimit(app, +1); paint(); }, 'btn small'));
  const toggle = el('label', 'toggle');
  const showAll = el('input');
  showAll.type = 'checkbox';
  showAll.addEventListener('change', () => { setShowAll(app, showAll.checked); paint(); });
  toggle.append(showAll, el('span', '', 'Mostrar todas las estrellas'));
  const testBtn = button(store.get('magDone', false) ? 'Repetir el test de mi cielo' : 'Hacer el test de mi cielo (2 minutos)', () => nav.show('magtest'), store.get('magDone', false) ? 'btn' : 'btn primary');
  sky.append(skyHead, line, adj, toggle, testBtn);
  paint();

  // ---- next lesson
  const code = nextLesson(app);
  const lesson = LESSONS[code];
  const next = el('section', 'l-card');
  const nh = el('div', 'l-card-head');
  nh.append(el('h3', '', 'Tu próxima lección'));
  next.append(nh, para(`${app.catalog.constellations.get(code).es}: ${lesson.figure}`), button('Empezar la lección', () => nav.show('lesson', code), 'btn primary'));

  // ---- play
  const play = el('section', 'l-card');
  const s = summary();
  const ph = el('div', 'l-card-head');
  ph.append(el('h3', '', 'Poné a prueba lo que sabés'));
  play.append(ph, para(`Constelaciones: ${s.seen} vistas, ${s.found} encontradas, ${s.passed} aprobadas de ${s.total}.`), button('Jugar', () => nav.show('quiz'), 'btn primary'));

  box.append(next, sky, play);

  // ---- collapsible lists
  const det = (title) => {
    const d = el('details', 'l-details');
    d.append(el('summary', '', title));
    box.append(d);
    return d;
  };
  const dc = det('Todas las constelaciones');
  for (const o of pathOrder(app)) {
    const st = statusOf(o.code);
    const b = button('', () => nav.show('lesson', o.code), 'btn l-row');
    b.append(el('strong', '', app.catalog.constellations.get(o.code).es), el('span', '', `${o.alt >= 20 ? ' · se ve ahora' : ''}${st ? ` · ${BADGE[st]}` : ''}`));
    dc.append(b);
  }
  const ds = det('Estrellas para conocer');
  for (const c of [...starsContent].sort((a, b) => a.nivel - b.nivel || app.catalog.mag[app.catalog.hipIndex.get(a.hip)] - app.catalog.mag[app.catalog.hipIndex.get(b.hip)])) {
    const i = app.catalog.hipIndex.get(c.hip);
    const b = button('', () => app.goTo(app.sky.describe({ type: 'star', index: i })), 'btn l-row');
    b.append(el('strong', '', app.catalog.starName(i)), el('span', '', ` · mag ${fmtMagEs(app.catalog.mag[i])}`));
    ds.append(b);
  }
  const dk = det('Conceptos básicos');
  for (const c of concepts) {
    const d = el('details', 'l-details inner');
    d.append(el('summary', '', c.title));
    for (const t of c.text) d.append(para(t));
    dk.append(d);
  }
  return null;
}
