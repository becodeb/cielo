// Spanish text helpers for the UI (pure, unit tested).
import { normDeg } from './astro.js';

const POINTS8 = ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'];
const SHORT8 = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];

/** Compass name for an azimuth (degrees from North through East). */
export function compassPoint(az, short = false) {
  const i = Math.round(normDeg(az) / 45) % 8;
  return (short ? SHORT8 : POINTS8)[i];
}

/** Plain-words description of a magnitude (smaller number = brighter). */
export function magLabel(m) {
  if (m < -10) return 'brillantísimo, lo más brillante del cielo';
  if (m < -3) return 'brillantísimo';
  if (m < 0) return 'muy brillante';
  if (m < 1.5) return 'brillante';
  if (m < 3) return 'se ve fácil';
  if (m < 4.5) return 'se ve bien en cielo oscuro';
  if (m <= 6) return 'solo en cielo muy oscuro';
  return 'hace falta binocular';
}

export const fmtMag = (m) => (m >= 0 ? '' : '−') + Math.abs(m).toFixed(1);

/** "32° sobre el horizonte, hacia el noreste" / "bajo el horizonte". */
export function altAzText(alt, az) {
  const dir = compassPoint(az);
  if (alt < -0.5) return `Ahora está ${Math.round(-alt)}° bajo el horizonte (hacia el ${dir}), no se ve.`;
  if (alt < 3) return `Está justo en el horizonte, hacia el ${dir}.`;
  return `Está ${Math.round(alt)}° sobre el horizonte, hacia el ${dir} (acimut ${Math.round(az)}°).`;
}

export const pad2 = (n) => String(n).padStart(2, '0');

/** "Ahora · 22:31" style label. */
export function timeLabel(date, live) {
  const hm = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  if (live) return `Ahora · ${hm}`;
  const days = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  return `${days[date.getDay()]} ${date.getDate()}/${date.getMonth() + 1} · ${hm}`;
}

export const fmtCoord = (v, pos, neg) => `${Math.abs(v).toFixed(2)}° ${v >= 0 ? pos : neg}`;
export const fmtLatLon = (lat, lon) => `${fmtCoord(lat, 'N', 'S')}, ${fmtCoord(lon, 'E', 'O')}`;
