// AR controller (stub until T03): keeps the interface the UI expects.
export function createAR(app) {
  const ar = {
    active: false,
    toggle() { app.toast('El modo AR llega enseguida.'); },
  };
  return ar;
}
