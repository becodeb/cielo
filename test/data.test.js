import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
const load = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));

test('stars.json: compact arrays [ra, dec, mag, bv, hip] with RA in [0, 360)', () => {
  const stars = load('stars.json');
  assert.ok(stars.length > 5000);
  for (const [ra, dec, mag, , hip] of stars) {
    assert.ok(ra >= 0 && ra < 360, `ra ${ra}`);
    assert.ok(dec >= -90 && dec <= 90);
    assert.ok(Number.isFinite(mag));
    assert.ok(Number.isInteger(hip));
  }
  const sirius = stars.find((s) => s[4] === 32349);
  assert.ok(Math.abs(sirius[0] - 101.287) < 0.01 && Math.abs(sirius[1] + 16.716) < 0.01);
  assert.equal(stars[0][4], 32349, 'sorted by brightness');
});

test('names, constellations (Spanish), lines and Milky Way are present', () => {
  const names = load('names.json');
  assert.equal(names[32349][0], 'Sirio');
  const cons = load('constellations.json');
  assert.equal(cons.find((c) => c.id === 'Cru').es, 'Cruz del Sur');
  assert.equal(cons.find((c) => c.id === 'Ori').es, 'Orión');
  const lines = load('constellation-lines.json');
  assert.ok(lines.Cru.length >= 2);
  const mw = load('milkyway.json');
  assert.equal(mw.length, 5);
  assert.ok(fs.statSync(path.join(dir, 'milkyway.json')).size < 60_000);
});

test('d3-celestial license is shipped', () => {
  assert.match(fs.readFileSync(path.join(dir, 'LICENSE-d3-celestial.txt'), 'utf8'), /BSD|Redistribution/i);
});
