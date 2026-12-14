// Info-card enrichment: Spanish "what is it", "how to find it" and curiosities for every
// object type, plus the link between stars and their constellation lessons.
import { el, button, fmtNum } from './dom.js';
import { magPlain } from './magnitude.js';
import { figure } from './figure.js';
import { moonReport } from './skynow.js';
import starsContent from '../../data/learn/stars.js';
import { SHORT, LESSONS } from '../../data/learn/constellations.js';
import { PLANETS, SUN, MOON, DSO, POLES } from '../../data/learn/objects.js';
import { compassPoint } from '../format.js';

const byHip = new Map(starsContent.map((s) => [s.hip, s]));
export const starContent = (hip) => byHip.get(hip);

const list = (items) => {
  const ul = el('ul', 'l-list');
  for (const t of items) ul.append(el('li', '', t));
  return ul;
};
const section = (title, body) => ({ title, body });

export function installCards(app) {
  const cat = app.catalog;

  const chips = (indices, label) => {
    const box = el('div', 'l-chips');
    for (const index of indices) {
      box.append(button(cat.starName(index), () => app.goTo(app.sky.describe({ type: 'star', index })), 'btn chip'));
    }
    return box;
  };

  function starCard(d) {
    const out = [];
    const c = byHip.get(d.hip);
    const home = app.settings.homeLimitMag ?? 4;
    out.push(section('¿Se ve desde tu casa?', `${magPlain(d.mag)} ${d.mag <= home ? 'Con el cielo que marcaste, la ves a simple vista.' : 'Con el cielo que marcaste, probablemente no la veas a simple vista.'}`));
    if (c) {
      out.push(section('Qué es', `${c.kind} Está a unos ${c.ly < 20 ? fmtNum(c.ly) : Math.round(c.ly).toLocaleString('es-AR')} años luz: la luz que ves salió hace ese tiempo.`));
      out.push(section('Cómo encontrarla', c.how));
      out.push(section('Curiosidades', list(c.facts)));
    }
    const code = d.constellation;
    if (code && cat.constellations.has(code)) {
      const name = cat.constellations.get(code).es;
      const box = el('div');
      box.append(el('p', 'l-p', `Forma parte de: ${name}`));
      const hasLesson = Boolean(LESSONS[code]);
      box.append(button(hasLesson ? `Ver la lección de ${name}` : `Ver ${name}`, () => {
        if (hasLesson) app.learn.openLesson(code);
        else app.goTo(app.sky.describe({ type: 'constellation', id: code }));
      }));
      out.push(section('Constelación', box));
    }
    return out;
  }

  function constellationCard(d) {
    const code = d.id;
    const out = [];
    const short = SHORT[code];
    if (short) out.push(section('Qué significa', `${short[0]}. ${short[1]}`));
    const h = app.sky.locate(d);
    const c = cat.constellations.get(code);
    if (h && c) {
      const maxAlt = 90 - Math.abs(app.location.lat - c.dec);
      const view = maxAlt < 10 ? 'Desde donde estás casi no se ve: queda muy cerca del horizonte.' : maxAlt < 30 ? 'Desde donde estás se ve baja, cerca del horizonte.' : 'Desde donde estás se ve bien.';
      out.push(section('Desde tu casa', view));
    }
    const fig = figure(cat, code);
    const main = LESSONS[code] ? LESSONS[code].stars.map((hip) => cat.hipIndex.get(hip)).filter((i) => i !== undefined) : fig.stars.filter((s) => s.mag < 3.5).slice(0, 6).map((s) => s.index);
    if (main.length) {
      const box = el('div');
      box.append(el('p', 'l-p', 'Tocá una estrella para verla en el cielo:'));
      box.append(chips(main));
      out.push(section('Estrellas principales', box));
    }
    if (LESSONS[code]) out.push(section('Aprender', button('Ver la lección', () => app.learn.openLesson(code), 'btn primary')));
    return out;
  }

  function bodyCard(spec) {
    const out = [section('Qué es', spec.que), section('Cómo encontrarlo', spec.como)];
    if (spec.datos?.length) out.push(section('Curiosidades', list(spec.datos)));
    return out;
  }

  app.registerInfoProvider((d) => {
    switch (d.type) {
      case 'star': return starCard(d);
      case 'constellation': return constellationCard(d);
      case 'planet': return PLANETS[d.id] ? bodyCard(PLANETS[d.id]) : null;
      case 'sun': return bodyCard(SUN);
      case 'moon': {
        const m = moonReport(app.date, app.location.lat, app.location.lon);
        return [section('Esta noche', m.bother), ...bodyCard(MOON)];
      }
      case 'dso': return DSO[d.id] ? bodyCard(DSO[d.id]) : null;
      case 'pole': return POLES[d.id] ? bodyCard(POLES[d.id]) : null;
      default: return null;
    }
  });

  return { compassPoint };
}
