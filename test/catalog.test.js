import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCatalog, bvToRgb, normalize } from '../public/js/catalog.js';
import { effectiveLimit } from '../public/js/sky.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
const load = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const catalog = buildCatalog({
  stars: load('stars.json'),
  names: load('names.json'),
  constellations: load('constellations.json'),
  lines: load('constellation-lines.json'),
  milkyway: load('milkyway.json'),
});

const first = (q) => catalog.search(q)[0];

test('catalog basics', () => {
  assert.equal(catalog.count, 5044);
  const i = catalog.hipIndex.get(32349);
  assert.equal(catalog.starName(i), 'Sirio');
  assert.equal(catalog.starDescriptor(i).constellationName, 'Perro Mayor');
  assert.equal(catalog.starName(catalog.hipIndex.get(30438)), 'Canopo');
  assert.equal(catalog.starDesignation(catalog.hipIndex.get(60718)), 'α1 Crucis');
});

test('search understands Spanish and common names', () => {
  assert.equal(first('sirio').label, 'Sirio');
  assert.equal(first('Sírio').label, 'Sirio');
  assert.equal(first('orión').ref.id, 'Ori');
  assert.equal(first('orion').label, 'Orión');
  assert.deepEqual(first('luna').ref, { type: 'moon', id: 'moon' });
  assert.deepEqual(first('marte').ref, { type: 'planet', id: 'mars' });
  assert.deepEqual(first('jupiter').ref, { type: 'planet', id: 'jupiter' });
  assert.equal(first('cruz del sur').ref.id, 'Cru');
  assert.equal(first('canopo').label, 'Canopo');
  assert.equal(first('alfa centauri').label, 'Alfa Centauri');
  assert.equal(first('rigil').label, 'Alfa Centauri');
  assert.equal(first('tres marias').label, 'Alnilam');
  assert.equal(first('polo sur').ref.id, 'polo-sur');
  const clouds = catalog.search('nubes de magallanes').map((r) => r.ref.id);
  assert.ok(clouds.includes('lmc') && clouds.includes('smc'));
  assert.deepEqual(catalog.search('zzzz'), []);
});

test('normalize strips accents and punctuation', () => {
  assert.equal(normalize('  Píscis  Austrinus! '), 'piscis austrinus');
});

test('B-V colours go from blue to orange', () => {
  const blue = bvToRgb(-0.3);
  const orange = bvToRgb(1.6);
  assert.ok(blue[2] > blue[0]);
  assert.ok(orange[0] > orange[2]);
});

test('twilight lowers the visible magnitude limit', () => {
  assert.equal(effectiveLimit(6, -25), 6);
  assert.ok(effectiveLimit(6, -9) < 5 && effectiveLimit(6, -9) > 3);
  assert.ok(effectiveLimit(6, 10) < -1);
  assert.equal(effectiveLimit(3, -25), 3);
});
