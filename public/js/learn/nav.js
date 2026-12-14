// Minimal view switcher for the "Aprender" panel: one obvious step at a time.
import { el, button } from './dom.js';

export function createNav(box, app, hl, views) {
  let cleanup = null;
  const nav = {
    app, hl, box,
    show(name, arg) {
      if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
      box.replaceChildren();
      box.scrollTop = 0;
      hl.clear();
      cleanup = views[name](nav, arg) || null;
    },
    destroy() {
      if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
      hl.clear();
    },
    back(label = '← Volver') { return button(label, () => nav.show('home'), 'btn ghost l-back'); },
  };
  return nav;
}

export const heading = (text) => el('h3', 'l-h', text);
