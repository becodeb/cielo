// AR controller: turns phone orientation into the sky view and handles
// permissions, magnetic declination and friendly fallbacks.
import { OrientationSensor, VectorSmoother, vectorsToView, addAzimuth, sensorSupport } from './orientation.js';
import { declination } from './geomag.js';

const AR_FOV = 70; // degrees across the screen's long side: close to a phone camera

export function createAR(app) {
  const sky = app.sky;
  const smoother = new VectorSmoother();
  let sensor = null;
  let watchdog = 0;
  let savedFov = null;
  let nudge = 0; // manual heading fine-tune (degrees), set by dragging in AR
  let nudgeToasted = false;

  const ar = {
    active: false,
    state: 'off', // off | starting | on | unavailable
    compass: null, // 'absolute' | 'ios' | 'relative' | null
    get nudge() { return nudge; },

    /** Declination in degrees (east positive) currently applied to magnetic headings. */
    declination() {
      const s = app.settings.declination;
      const n = Number(s);
      if (s !== 'auto' && Number.isFinite(n)) return n;
      return declination(app.location.lat, app.location.lon, new Date());
    },

    async toggle() { return ar.active || ar.state === 'starting' ? ar.disable() : ar.enable(); },

    /** Must be called from a tap (iOS asks for sensor permission here). */
    async enable() {
      if (ar.active || ar.state === 'starting') return ar.active;
      const sup = sensorSupport();
      if (!sup.ok) return fail(sup.reason === 'insecure'
        ? 'Para usar el modo AR el navegador necesita una conexión segura (HTTPS). Mientras tanto podés arrastrar el cielo con el dedo.'
        : 'Este dispositivo no tiene sensores de movimiento. Seguí arrastrando el cielo con el dedo.');
      ar.state = 'starting';
      // iOS: this call has to happen synchronously inside the tap handler.
      let perm;
      try { perm = await OrientationSensor.requestPermission(); } catch { perm = 'denied'; }
      if (perm !== 'granted') return fail('No diste permiso para usar los sensores. En el celu: Ajustes > Safari > Movimiento y orientación.');

      nudge = 0;
      smoother.reset();
      sensor = new OrientationSensor(onSample);
      sensor.start();
      savedFov = sky.view.fov;
      sky.arActive = true;
      sky.onArDrag = onDrag;
      sky.setView({ fov: AR_FOV });
      // No data after a moment = no real sensor (desktop browsers).
      watchdog = setTimeout(() => {
        if (ar.state !== 'on') fail('No recibo datos de los sensores de este dispositivo. Seguí arrastrando el cielo con el dedo.');
      }, 2500);
      app.emit('ar', { active: true, state: 'starting' });
      ar.active = true;
      return true;
    },

    disable() {
      clearTimeout(watchdog);
      if (sensor) { sensor.stop(); sensor = null; }
      const was = ar.active;
      ar.active = false;
      ar.state = 'off';
      ar.compass = null;
      sky.arActive = false;
      sky.onArDrag = null;
      if (was) sky.setView({ roll: 0, fov: savedFov ?? sky.view.fov });
      app.emit('ar', { active: false, state: 'off' });
      return false;
    },
  };

  function fail(message) {
    ar.disable();
    ar.state = 'unavailable';
    app.toast(message, 6000);
    app.emit('ar', { active: false, state: 'unavailable', message });
    return false;
  }

  function onSample({ f, u, compass }) {
    if (!ar.active) return;
    let { f: sf, u: su } = smoother.push(f, u);
    const magnetic = compass === 'absolute' || compass === 'ios';
    const decl = magnetic ? ar.declination() : 0;
    const shift = decl + nudge;
    if (shift) { sf = addAzimuth(sf, shift); su = addAzimuth(su, shift); }
    const v = vectorsToView(sf, su);
    sky.setView({ az: v.az, alt: v.alt, roll: v.roll });
    if (ar.state !== 'on' || ar.compass !== compass) {
      clearTimeout(watchdog);
      ar.state = 'on';
      ar.compass = compass;
      const d = decl.toFixed(1).replace('.', ',');
      const note = compass === 'relative'
        ? 'Este celu no entrega brújula: el norte puede no coincidir. Arrastrá el dedo para alinear el cielo.'
        : `Apuntá el celu al cielo. Para calibrar la brújula, movelo haciendo un 8 en el aire. Ya corrijo la declinación magnética (${d}°).`;
      app.emit('ar', { active: true, state: 'on', compass, declination: decl, note });
    }
  }

  function onDrag(dx) {
    const degPerPx = sky.view.fov / Math.max(sky.width, sky.height);
    nudge -= dx * degPerPx;
    if (!nudgeToasted) { nudgeToasted = true; app.toast('Ajuste fino: arrastrá el dedo para girar el cielo un poco.'); }
  }

  return ar;
}
