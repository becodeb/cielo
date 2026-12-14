import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from './helpers-catalog.js';
import stars from '../public/data/learn/stars.js';
import { SHORT, LESSONS } from '../public/data/learn/constellations.js';
import concepts from '../public/data/learn/concepts.js';
import facts from '../public/data/learn/facts.js';
import ladders from '../public/data/learn/ladders.js';
import { PLANETS, DSO, POLES } from '../public/data/learn/objects.js';
import { DEEP_SKY } from '../public/js/catalog.js';
import { PLANETS as PLANET_LIST } from '../public/js/astro.js';

test('every star lesson hip exists in the catalog, once', () => {
  assert.ok(stars.length >= 45);
  const seen = new Set();
  for (const s of stars) {
    assert.ok(catalog.hipIndex.has(s.hip), `missing hip ${s.hip} (${s.es})`);
    assert.ok(!seen.has(s.hip), `duplicate ${s.hip}`);
    seen.add(s.hip);
    assert.ok([1, 2, 3].includes(s.nivel));
    assert.ok(s.how && s.kind && s.facts.length >= 1 && s.facts.length <= 3, s.es);
    assert.ok(s.ly > 0);
  }
});

test('all 88 constellations have a short entry; codes match the catalog', () => {
  const codes = [...catalog.constellations.keys()];
  assert.equal(codes.length, 88);
  for (const c of codes) assert.ok(SHORT[c] && SHORT[c][0] && SHORT[c][1], `short for ${c}`);
  for (const c of Object.keys(SHORT)) assert.ok(catalog.constellations.has(c), `unknown code ${c}`);
});

test('full lessons: 30+, stars belong to their constellation', () => {
  const codes = Object.keys(LESSONS);
  assert.ok(codes.length >= 30);
  for (const code of codes) {
    const l = LESSONS[code];
    assert.ok(catalog.constellations.has(code), code);
    assert.ok(l.myth && l.how && l.tip && l.best && l.figure, code);
    assert.ok([1, 2, 3].includes(l.nivel));
    assert.ok(l.stars.length >= 1);
    for (const hip of l.stars) {
      assert.ok(catalog.hipIndex.has(hip), `${code}: missing hip ${hip}`);
      assert.equal(catalog.names[hip]?.[2], code, `${code}: hip ${hip} belongs to ${catalog.names[hip]?.[2]}`);
    }
  }
});

test('concepts, facts, objects', () => {
  assert.ok(concepts.length >= 5 && concepts.length <= 8);
  assert.ok(facts.length >= 60);
  assert.equal(new Set(facts).size, facts.length);
  for (const p of PLANET_LIST) assert.ok(PLANETS[p.id], p.id);
  for (const o of DEEP_SKY) assert.ok(DSO[o.id], o.id);
  for (const p of catalog.poles) assert.ok(POLES[p.id], p.id);
});

test('limiting magnitude ladders go from bright to faint and reach 5.5+', () => {
  for (const l of ladders) {
    assert.ok(catalog.constellations.has(l.con));
    let prev = -9;
    for (const hip of l.hips) {
      const i = catalog.hipIndex.get(hip);
      assert.ok(i !== undefined, `${l.id}: ${hip}`);
      assert.ok(catalog.mag[i] > prev, `${l.id} not ascending at ${hip}`);
      prev = catalog.mag[i];
    }
    assert.ok(prev >= 5.4, `${l.id} faintest ${prev}`);
    assert.ok(l.hips.length >= 7);
  }
});
