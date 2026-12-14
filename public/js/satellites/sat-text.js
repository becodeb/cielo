// Spanish wording for satellites and passes (pure helpers, unit tested).
import { compassPoint, pad2 } from '../format.js';

export const dir8 = (az) => compassPoint(az, true);

const DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "hoy 21:43", "mañana 05:12", "sáb 19/12 21:43" (device time zone). */
export function whenLabel(date, now = new Date()) {
  const hm = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  const diff = Math.round((startOfDay(date) - startOfDay(now)) / 86400000);
  if (diff === 0) return `hoy ${hm}`;
  if (diff === 1) return `mañana ${hm}`;
  return `${DAYS[date.getDay()]} ${date.getDate()}/${date.getMonth() + 1} ${hm}`;
}

/** "en 12 min", "en 2 h 05 min", "ya empezó", "terminó". */
export function countdown(ms, endMs = null) {
  if (endMs !== null && ms <= 0) return endMs > 0 ? 'pasando ahora' : 'ya pasó';
  if (ms <= 0) return 'ya empezó';
  const s = Math.round(ms / 1000);
  if (s < 90) return `en ${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `en ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `en ${h} h ${pad2(m % 60)} min`;
  const d = Math.floor(h / 24);
  return `en ${d} ${d === 1 ? 'día' : 'días'} ${h % 24} h`;
}

/** How high the maximum elevation is, in plain words. */
export function altWords(el) {
  if (el >= 70) return 'casi justo arriba tuyo';
  if (el >= 45) return 'bien alto';
  if (el >= 25) return 'a media altura';
  if (el >= 15) return 'algo bajo';
  return 'bajo, cerca del horizonte';
}

/** Brightness compared to well-known southern sky objects. */
export function brightnessWords(mag) {
  if (mag < -3) return 'casi tan brillante como Venus';
  if (mag < -1.5) return 'más brillante que Sirio, la estrella más brillante';
  if (mag < -0.5) return 'como Sirio o Canopo';
  if (mag < 0.5) return 'como Alfa Centauri o Vega';
  if (mag < 1.3) return 'como Acrux, la estrella de abajo de la Cruz del Sur';
  if (mag < 2.3) return 'como las estrellas de las Tres Marías';
  if (mag < 3.2) return 'más tenue que las Tres Marías, pero se ve fácil';
  if (mag < 4.2) return 'tenue: se ve bien con cielo oscuro';
  return 'muy tenue: hace falta cielo oscuro y buena vista';
}

/** Short title with the estimated magnitude. */
export const magText = (mag) => `mag ${mag >= 0 ? '' : '−'}${Math.abs(mag).toFixed(1)} aprox.`;

export function reasonText(reason, st) {
  switch (reason) {
    case 'below': return 'Está bajo el horizonte.';
    case 'daylight': return 'Todavía hay demasiada luz de día o de crepúsculo: el cielo no está lo bastante oscuro.';
    case 'shadow': return 'Está en la sombra de la Tierra: no le da el Sol, así que no brilla.';
    case 'faint': return `Está iluminado pero es muy tenue (mag ${st.mag.toFixed(1)} aprox.).`;
    default: return '';
  }
}

/** One-paragraph description of a pass for lists. */
export function passSummary(p) {
  const from = dir8(p.visStartAz);
  const to = dir8(p.visEndAz);
  let t = `Se ve de ${from} a ${to}, llega a ${Math.round(p.maxVisAlt)}° de altura (${altWords(p.maxVisAlt)}).`;
  if (p.entersShadow) t += ' Se apaga al entrar en la sombra de la Tierra.';
  if (p.startsInShadow) t += ' Empieza a verse cuando sale de la sombra.';
  if (p.inDaylightAtStart) t += ' Al comienzo todavía hay luz de día.';
  return t;
}
