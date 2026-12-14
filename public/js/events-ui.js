// Small DOM helpers and styles shared by the satellite and meteor features.
export const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

/** localStorage with the app's `cielo.v1.` prefix and JSON values. */
export const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(`cielo.v1.${key}`);
      return v === null ? fallback : JSON.parse(v);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`cielo.v1.${key}`, JSON.stringify(value)); } catch { /* private mode */ }
  },
};

const CSS = `
.ev-seg { display: flex; gap: 4px; background: #131936; border: 1px solid var(--line); border-radius: 12px; padding: 3px; margin: 6px 0 4px; }
.ev-seg button { flex: 1; min-height: 40px; border: 0; border-radius: 9px; background: none; color: var(--muted); font-weight: 600; font-size: 14px; }
.ev-seg button.on { background: var(--accent); color: #261800; }
.ev-sec { margin: 14px 0 6px; }
.ev-sec > h3 { margin: 0 0 6px; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); font-weight: 600; }
.ev-note { color: var(--muted); font-size: 12.5px; margin: 4px 0; line-height: 1.4; }
.ev-banner { display: flex; align-items: center; justify-content: space-between; gap: 8px; background: var(--accent-dim); border: 1px solid var(--accent); border-radius: 12px; padding: 8px 12px; margin: 8px 0; font-size: 13.5px; }
.ev-banner .btn { min-height: 40px; flex: none; }
.ev-item { display: flex; gap: 6px; align-items: stretch; margin: 6px 0; }
.ev-item .ev-main { flex: 1; min-width: 0; text-align: left; background: #111731; border: 1px solid var(--line); border-radius: 12px; padding: 9px 12px; }
.ev-item .ev-main:active { background: var(--accent-dim); }
.ev-t1 { display: block; font-weight: 600; font-size: 14.5px; }
.ev-t2 { display: block; color: var(--muted); font-size: 12.5px; margin-top: 2px; line-height: 1.35; }
.ev-bell { flex: none; width: 74px; background: none; border: 1px solid var(--line); border-radius: 12px; color: var(--muted); font-size: 12px; line-height: 1.2; padding: 4px; }
.ev-bell.on { border-color: var(--accent); color: var(--accent); background: var(--accent-dim); }
.ev-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 6px; }
.ev-chip { min-height: 36px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: none; color: var(--muted); font-size: 13px; }
.ev-chip.on { border-color: var(--accent); color: var(--accent); background: var(--accent-dim); }
.ev-badge { display: inline-block; font-size: 11px; font-weight: 700; padding: 1px 8px; border-radius: 999px; background: #9fe8b0; color: #0b2a14; margin-left: 6px; vertical-align: 1px; }
.ev-badge.soft { background: var(--accent-dim); color: var(--accent); }
.ev-details { margin: 10px 0; font-size: 13.5px; }
.ev-details summary { min-height: 40px; display: flex; align-items: center; color: var(--accent); font-weight: 600; }
.ev-details p { margin: 6px 0; color: var(--fg); line-height: 1.45; }
.ev-toggle { display: flex; align-items: center; gap: 12px; min-height: 44px; font-size: 14px; }
.ev-toggle input { width: 22px; height: 22px; accent-color: var(--accent); flex: none; }
.ev-big { width: 100%; min-height: 84px; border-radius: 20px; border: 2px solid var(--accent); background: var(--accent); color: #261800; font-size: 26px; font-weight: 800; letter-spacing: 0.01em; }
.ev-big:active { transform: scale(0.98); filter: brightness(1.1); }
.ev-count { display: flex; gap: 10px; margin: 8px 0; }
.ev-count > div { flex: 1; background: #111731; border: 1px solid var(--line); border-radius: 12px; padding: 8px 10px; text-align: center; }
.ev-count b { display: block; font-size: 22px; color: var(--accent); }
.ev-count span { font-size: 11.5px; color: var(--muted); }
.ev-select { width: 100%; min-height: 44px; font-size: 15px; color: var(--fg); background: #131936; border: 1px solid var(--line); border-radius: 12px; padding: 0 10px; }
.ev-bar { height: 6px; background: #131936; border-radius: 3px; overflow: hidden; margin: 6px 0; }
.ev-bar > i { display: block; height: 100%; background: var(--accent); }
`;

let injected = false;
export function injectStyles() {
  if (injected) return;
  injected = true;
  const s = document.createElement('style');
  s.id = 'events-ui-styles';
  s.textContent = CSS;
  document.head.append(s);
}

/** Row of chips; `onPick(id)` fires on tap. Returns {node, set(id)}. */
export function chips(options, active, onPick) {
  const node = el('div', 'ev-chips');
  const btns = new Map();
  for (const [id, label] of options) {
    const b = el('button', 'ev-chip', label);
    b.type = 'button';
    b.addEventListener('click', () => { set(id); onPick(id); });
    node.append(b);
    btns.set(id, b);
  }
  function set(id) { for (const [k, b] of btns) b.classList.toggle('on', k === id); }
  set(active);
  return { node, set };
}

export function button(text, cls, onClick) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}
