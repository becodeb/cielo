// Tiny localStorage wrapper using the same key prefix as the app core.
const mem = new Map();
export const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(`cielo.v1.learn.${key}`);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return mem.has(key) ? mem.get(key) : fallback;
    }
  },
  set(key, value) {
    mem.set(key, value);
    try { localStorage.setItem(`cielo.v1.learn.${key}`, JSON.stringify(value)); } catch { /* private mode */ }
  },
};
