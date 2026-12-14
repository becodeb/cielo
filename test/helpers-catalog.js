// Test helper: build the real catalog from public/data without a browser.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCatalog } from '../public/js/catalog.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
const load = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
export const catalog = buildCatalog({
  stars: load('stars.json'),
  names: load('names.json'),
  constellations: load('constellations.json'),
  lines: load('constellation-lines.json'),
  milkyway: load('milkyway.json'),
});
