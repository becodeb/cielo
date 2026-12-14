import test from 'node:test';
import assert from 'node:assert/strict';
import { compassPoint, magLabel, altAzText, timeLabel, fmtLatLon } from '../public/js/format.js';
import { findHint } from '../public/js/find.js';

test('compass points', () => {
  assert.equal(compassPoint(0), 'norte');
  assert.equal(compassPoint(359), 'norte');
  assert.equal(compassPoint(225), 'suroeste');
  assert.equal(compassPoint(95, true), 'E');
  assert.equal(compassPoint(270, true), 'O');
});

test('magnitude and position text', () => {
  assert.match(magLabel(-1.4), /muy brillante/);
  assert.match(magLabel(5.9), /muy oscuro/);
  assert.match(altAzText(32, 45), /32° sobre el horizonte, hacia el noreste/);
  assert.match(altAzText(-10, 180), /bajo el horizonte/);
});

test('time and coordinates', () => {
  assert.equal(timeLabel(new Date(2026, 11, 14, 22, 5), true), 'Ahora · 22:05');
  assert.match(timeLabel(new Date(2026, 11, 14, 22, 5), false), /^lun 14\/12 · 22:05$/);
  assert.equal(fmtLatLon(-34.6, -58.4), '34.60° S, 58.40° O');
});

test('find hints', () => {
  const h = findHint({ az: 0, alt: 10 }, { az: 90, alt: 50 }, true);
  assert.match(h.text, /Girá a la derecha y subí el celu/);
  assert.ok(h.dAz > 0 && h.dAlt > 0 && !h.centered);
  // shortest way round: from 350 to 10 is a small right turn, not a left turn
  assert.ok(findHint({ az: 350, alt: 0 }, { az: 10, alt: 0 }).dAz > 0);
  assert.match(findHint({ az: 10, alt: 0 }, { az: 200, alt: 0 }).text, /Date vuelta/);
  const c = findHint({ az: 100, alt: 20 }, { az: 101, alt: 21 });
  assert.ok(c.centered);
  assert.equal(c.text, '¡Ahí está!');
  assert.match(findHint({ az: 0, alt: 0 }, { az: 0, alt: -30 }, true).text, /bajo el horizonte/);
  assert.match(findHint({ az: 0, alt: 0 }, { az: 0, alt: 30 }, false).text, /[Mm]irá más arriba/);
});
