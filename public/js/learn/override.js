// Temporary settings overrides (hide labels during a quiz, show all stars during the test).
// A backup is kept in localStorage so a reload in the middle never leaves the settings changed.
import { store } from './store.js';
import { syncLimit } from './magnitude.js';

export function temporarily(app, patch) {
  const backup = store.get('backup', {});
  for (const k of Object.keys(patch)) if (!(k in backup)) backup[k] = app.settings[k];
  store.set('backup', backup);
  for (const [k, v] of Object.entries(patch)) app.settings[k] = v;
  syncLimit(app);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const b = store.get('backup', {});
    for (const k of Object.keys(patch)) {
      if (k in b) { app.settings[k] = b[k]; delete b[k]; }
    }
    store.set('backup', b);
    syncLimit(app);
  };
}

/** At startup: undo overrides left over from an interrupted session. */
export function restoreBackup(app) {
  const b = store.get('backup', {});
  const keys = Object.keys(b);
  if (!keys.length) return;
  for (const k of keys) app.settings[k] = b[k];
  store.set('backup', {});
}
