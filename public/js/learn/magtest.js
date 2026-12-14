// "¿Qué tan oscuro es tu cielo?": guided limiting-magnitude test. Shows ladder stars one by one,
// asks "¿la ves?", and applies the result to the map (homeLimitMag + limitMag).
import { el, button, para, fmtNum, fmtMagEs } from './dom.js';
import { store } from './store.js';
import { temporarily } from './override.js';
import { pickLadder, limitFromAnswers, describeLimit, setHomeLimit, nudgeLimit, MIN_LIMIT, MAX_LIMIT } from './magnitude.js';
import { sunEvents, referenceTime, clock } from './skynow.js';
import ladders from '../../data/learn/ladders.js';
import { compassPoint } from '../format.js';

export function magtestView(nav) {
  const { app, box, hl } = nav;
  const cat = app.catalog;
  const { lat, lon } = app.location;
  const wasLive = app.isLive;
  const prevDate = app.date;
  let shifted = false;
  let restore = null;

  const finishAll = () => {
    restore?.();
    restore = null;
    if (shifted) { shifted = false; if (wasLive) app.goLive(); else app.setDate(prevDate, { live: false }); }
    hl.clear();
  };

  function intro() {
    box.replaceChildren();
    box.append(nav.back());
    box.append(el('h2', 'l-title', '¿Qué tan oscuro es tu cielo?'));
    const ev = sunEvents(app.date, lat, lon);
    if (ev.sunAlt > -12) {
      const when = ev.dark || referenceTime(app.date, lat, lon);
      box.append(para(`Todavía no es de noche del todo (oscurece a eso de las ${clock(when)}). Este test funciona de noche, con la vista acostumbrada a la oscuridad.`));
      box.append(para('Mientras tanto podés practicar: te muestro cómo será el cielo de esta noche.'));
      box.append(button('Practicar con el cielo de esta noche', () => { app.setDate(new Date(when.getTime() + 30 * 60000), { live: false }); shifted = true; begin(); }, 'btn primary'));
      box.append(button('Volver más tarde', () => nav.show('home'), 'btn ghost'));
      return;
    }
    box.append(para('Vamos a mostrar estrellas cada vez más débiles y vos me decís si las ves a simple vista. Con eso ajusto el mapa para que muestre lo mismo que ves vos.'));
    const ul = el('ul', 'l-list');
    ul.append(
      el('li', '', 'Salí a un lugar sin luz directa en los ojos.'),
      el('li', '', 'Esperá un minuto sin mirar la pantalla fuerte (usá el modo rojo si querés).'),
      el('li', '', 'Mirá el cielo, no el celu, cuando contestes.'),
    );
    box.append(ul);
    box.append(button('Empezar', begin, 'btn primary'));
  }

  function begin() {
    restore = temporarily(app, { showAllStars: true });
    const pick = pickLadder(cat, app.date, lat, lon, ladders);
    const steps = [];
    let i = 0;
    let misses = 0;

    function step() {
      box.replaceChildren();
      const s = pick.stars[i];
      hl.setRing({ index: s.index, label: `magnitud ${fmtMagEs(s.mag)}` });
      hl.frameStar(s.index, 45);
      box.append(el('p', 'l-note', `Estrella ${i + 1} de ${pick.stars.length} · zona de ${pick.ladder.name}`));
      if (i === 0) box.append(para(pick.ok ? pick.ladder.where : `${pick.ladder.where} Ahora está algo baja: si podés, probá más tarde.`));
      box.append(el('h3', 'l-h', `Mirá hacia el ${compassPoint(s.az)}, a ${Math.round(s.alt)}° de altura.`));
      box.append(para('Buscá la estrella marcada con el círculo en el cielo real, no en la pantalla. ¿La ves?'));
      const row = el('div', 'l-options');
      row.append(button('¡La veo!', () => answer(true), 'btn primary l-opt'), button('No la veo', () => answer(false), 'btn l-opt'));
      box.append(row, button('Cancelar', () => nav.show('home'), 'btn ghost'));
    }
    function answer(seen) {
      steps.push({ mag: pick.stars[i].mag, seen });
      misses = seen ? 0 : misses + 1;
      i++;
      if (misses >= 2 || i >= pick.stars.length) result(); else step();
    }
    function result() {
      const limit = Math.min(MAX_LIMIT, Math.max(MIN_LIMIT, limitFromAnswers(steps)));
      finishAll();
      setHomeLimit(app, limit);
      store.set('magDone', true);
      box.replaceChildren();
      hl.clear();
      const d = describeLimit(limit);
      box.append(el('h2', 'l-title', `Tu cielo llega hasta magnitud ${fmtNum(limit)}`));
      box.append(el('h3', 'l-h', d.title), para(d.text));
      box.append(para(`Ya ajusté el mapa: ahora muestra las estrellas hasta magnitud ${fmtNum(limit)}, las que podés ver desde tu casa.`, 'l-ok'));
      box.append(para('Si otra noche ves más o menos estrellas que en la app, tocá estos botones y listo:'));
      const row = el('div', 'btn-row');
      row.append(button('Veo menos estrellas', () => { nudgeLimit(app, -1); app.toast(`Ahora: hasta magnitud ${fmtNum(app.settings.homeLimitMag)}`); }, 'btn small'), button('Veo más estrellas', () => { nudgeLimit(app, +1); app.toast(`Ahora: hasta magnitud ${fmtNum(app.settings.homeLimitMag)}`); }, 'btn small'));
      box.append(row, button('Listo, ver el cielo', () => app.closePanel(), 'btn primary'), button('Repetir el test', () => nav.show('magtest'), 'btn ghost'));
    }
    step();
  }

  intro();
  return finishAll;
}
