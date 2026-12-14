// "Find this object" guidance: which way to turn, in Spanish. Pure functions.
import { angDiff } from './astro.js';

const THRESH = 5; // degrees before a hint is given
export const CENTERED_DEG = 3;

/**
 * @param view   {az, alt} current view direction (degrees)
 * @param target {az, alt} object direction (degrees)
 * @param ar     true when the phone is the viewfinder ("celu"), false for drag mode
 * @returns {{text: string, dAz: number, dAlt: number, centered: boolean, belowHorizon: boolean, dist: number}}
 */
export function findHint(view, target, ar = true) {
  const dAz = angDiff(view.az, target.az); // + = object to the right
  const dAlt = target.alt - view.alt; // + = object higher
  const parts = [];
  if (Math.abs(dAz) > 135) parts.push('Date vuelta');
  else if (dAz > THRESH) parts.push(`Girá a la derecha${Math.abs(dAz) > 45 ? '' : ' un poco'}`);
  else if (dAz < -THRESH) parts.push(`Girá a la izquierda${Math.abs(dAz) > 45 ? '' : ' un poco'}`);
  if (dAlt > THRESH) parts.push(ar ? 'subí el celu' : 'mirá más arriba');
  else if (dAlt < -THRESH) parts.push(ar ? 'bajá el celu' : 'mirá más abajo');
  let text = parts.join(' y ');
  if (text) text = text[0].toUpperCase() + text.slice(1);
  // Great-circle distance between the two directions
  const r = Math.PI / 180;
  const cosd =
    Math.sin(view.alt * r) * Math.sin(target.alt * r) +
    Math.cos(view.alt * r) * Math.cos(target.alt * r) * Math.cos(dAz * r);
  const dist = Math.acos(Math.max(-1, Math.min(1, cosd))) / r;
  const centered = dist < CENTERED_DEG;
  const belowHorizon = target.alt < -0.5;
  if (centered) text = belowHorizon ? 'Está justo ahí, pero bajo el horizonte' : '¡Ahí está!';
  else if (belowHorizon) text = `${text ? `${text}. ` : ''}Ahora está bajo el horizonte`;
  return { text, dAz, dAlt, centered, belowHorizon, dist };
}
