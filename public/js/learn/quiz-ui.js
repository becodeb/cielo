// Quiz view: "¿Qué constelación es?" and "¿Cuál es esta estrella?", with streak and
// spaced repetition. Labels are hidden while a question is open.
import { el, button, para } from './dom.js';
import { store } from './store.js';
import { temporarily } from './override.js';
import { constellationQuestion, starQuestion, record } from './quiz.js';
import { mark } from './progress.js';
import { referenceTime, sunEvents, clock } from './skynow.js';
import { SHORT } from '../../data/learn/constellations.js';

export function quizView(nav, arg = {}) {
  const { app, box, hl } = nav;
  const cat = app.catalog;
  const { lat, lon } = app.location;
  const stats = store.get('qstats', {});
  const st = { round: 0, score: 0, streak: 0, best: store.get('bestStreak', 0), last: null, kind: null };

  const restore = temporarily(app, { showStarNames: false, showConstellations: false });
  const wasLive = app.isLive;
  const prevDate = app.date;
  let note = '';
  const ev = sunEvents(app.date, lat, lon);
  if (ev.sunAlt > -12) {
    const d = new Date((ev.dark || referenceTime(app.date, lat, lon)).getTime() + 30 * 60000);
    app.setDate(d, { live: false });
    note = `Todavía es de día: te muestro el cielo de esta noche a las ${clock(d)}.`;
  }

  function next() {
    box.replaceChildren();
    hl.clear();
    st.round++;
    const kind = arg.forceCode ? 'con' : st.kind === 'con' ? 'star' : 'con';
    st.kind = kind;
    const base = { catalog: cat, date: app.date, lat, lon, stats, round: st.round, lastId: st.last };
    const q = kind === 'con' ? constellationQuestion({ ...base, forceCode: arg.forceCode || null }) : starQuestion(base);
    st.last = q.id;

    const top = el('div', 'l-quiz-top');
    top.append(el('span', '', `Pregunta ${st.round}`), el('span', '', `Aciertos ${st.score}`), el('span', '', `Racha ${st.streak}`));
    box.append(top);
    if (note) box.append(para(note, 'l-note'));
    box.append(el('h3', 'l-h', kind === 'con' ? '¿Qué constelación es la que está marcada en el cielo?' : '¿Qué estrella es la que tiene el círculo?'));

    if (kind === 'con') { hl.setFocus({ code: q.code, lines: true, labels: false, dim: false }); hl.frameConstellation(q.code); }
    else { hl.setRing({ index: q.index }); hl.frameStar(q.index, 55); }

    const opts = el('div', 'l-options');
    const buttons = new Map();
    const feedback = el('div', 'l-feedback');
    for (const o of q.options) {
      const b = button(o.label, () => answer(o.id), 'btn l-opt');
      buttons.set(o.id, b);
      opts.append(b);
    }
    box.append(opts, feedback);

    function answer(id) {
      const ok = id === q.answerId;
      for (const [k, b] of buttons) {
        b.disabled = true;
        if (k === q.answerId) b.classList.add('right');
        else if (k === id) b.classList.add('wrong');
      }
      record(stats, q.id, ok, st.round);
      store.set('qstats', stats);
      if (ok) { st.score++; st.streak++; if (st.streak > st.best) { st.best = st.streak; store.set('bestStreak', st.best); } } else st.streak = 0;
      if (kind === 'con') {
        if (ok) mark(q.code, 'passed');
        hl.setFocus({ code: q.code, lines: true, labels: true, dim: false });
      } else {
        hl.setRing({ index: q.index, label: cat.starName(q.index), color: ok ? '#9fe8b0' : '#ffb3a0' });
      }
      const name = kind === 'con' ? cat.constellations.get(q.code).es : cat.starName(q.index);
      feedback.append(
        para(ok ? `¡Correcto! Es ${name}.${st.streak >= 3 ? ` Llevás ${st.streak} seguidas.` : ''}` : `No: es ${name}. Va a volver a aparecer más adelante.`, ok ? 'l-ok' : 'l-bad'),
        para(kind === 'con' ? (SHORT[q.code]?.[1] || '') : q.explain),
      );
      const row = el('div', 'btn-row');
      row.append(button('Siguiente', next, 'btn small primary'), button('Terminar', () => nav.show('home'), 'btn small'));
      feedback.append(row);
    }
  }
  next();

  return () => {
    restore();
    if (note) { if (wasLive) app.goLive(); else app.setDate(prevDate, { live: false }); }
  };
}
