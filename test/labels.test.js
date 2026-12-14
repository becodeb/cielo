import test from 'node:test';
import assert from 'node:assert/strict';
import { createLabelPlacer, placeLabels, rectsOverlap } from '../public/js/labels.js';

test('rectsOverlap handles touching, overlapping and padded boxes', () => {
  assert.equal(rectsOverlap([0, 0, 10, 10], [5, 5, 15, 15]), true);
  assert.equal(rectsOverlap([0, 0, 10, 10], [10, 0, 20, 10]), false);
  assert.equal(rectsOverlap([0, 0, 10, 10], [11, 0, 20, 10], 2), true);
});

test('placer keeps the first label and rejects overlapping ones', () => {
  const p = createLabelPlacer(0);
  assert.equal(p.tryPlace(0, 0, 50, 14), true);
  assert.equal(p.tryPlace(40, 5, 90, 19), false);
  assert.equal(p.tryPlace(60, 0, 100, 14), true);
  p.reset();
  assert.equal(p.tryPlace(40, 5, 90, 19), true);
});

test('placeLabels: higher priority wins, blocked areas are avoided, centered labels use half width', () => {
  const rigil = { text: 'Alfa Centauri', x: 100, y: 100, w: 70, h: 14, align: 'left', prio: 80 };
  const toliman = { text: 'Toliman', x: 104, y: 104, w: 45, h: 14, align: 'left', prio: 60 };
  const far = { text: 'Hadar', x: 300, y: 100, w: 36, h: 14, align: 'left', prio: 70 };
  const kept = placeLabels([toliman, far, rigil]).map((l) => l.text);
  assert.deepEqual(kept, ['Alfa Centauri', 'Hadar']);
  const centered = { text: 'CRUZ', x: 20, y: 50, w: 40, h: 14, align: 'center', prio: 10 };
  assert.equal(placeLabels([centered], [[0, 40, 5, 60]]).length, 0); // spans x -0..40, hits the block
  assert.equal(placeLabels([centered], [[50, 40, 70, 60]]).length, 1);
});
