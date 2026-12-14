// Small DOM helpers shared by the learning panels.
export const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export const button = (label, onClick, cls = 'btn') => {
  const b = el('button', cls, label);
  b.type = 'button';
  if (onClick) b.addEventListener('click', onClick);
  return b;
};

export const para = (text, cls = '') => el('p', `l-p ${cls}`.trim(), text);

export const fmtNum = (n, d = 1) => n.toFixed(d).replace('.', ',');
export const fmtMagEs = (m) => (m < 0 ? '−' : '') + Math.abs(m).toFixed(1).replace('.', ',');
