// Static sky catalog: stars, names, constellations, Milky Way, a few deep-sky
// objects, and a Spanish-friendly search index. No DOM, testable in Node.
import { equatorialVector, PLANETS } from './astro.js';

const GREEK = {
  α: ['alfa', 'alpha'], β: ['beta'], γ: ['gamma'], δ: ['delta'], ε: ['epsilon', 'épsilon'],
  ζ: ['zeta'], η: ['eta'], θ: ['theta'], ι: ['iota'], κ: ['kappa'], λ: ['lambda'],
  μ: ['mu'], ν: ['nu'], ξ: ['xi'], ο: ['omicron'], π: ['pi'], ρ: ['rho'], σ: ['sigma'],
  τ: ['tau'], υ: ['upsilon'], φ: ['phi'], χ: ['chi'], ψ: ['psi'], ω: ['omega'],
};

export const normalize = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9αβγδεζηθικλμνξοπρστυφχψω ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Deep-sky objects worth showing from the south. RA/Dec in degrees (J2000). */
export const DEEP_SKY = [
  { id: 'lmc', name: 'Gran Nube de Magallanes', short: 'Gran Nube', ra: 80.89, dec: -69.76, mag: 0.4, size: 5.4, kind: 'galaxy', also: ['nube de magallanes', 'nubes de magallanes', 'lmc'] },
  { id: 'smc', name: 'Pequeña Nube de Magallanes', short: 'Pequeña Nube', ra: 13.19, dec: -72.83, mag: 2.1, size: 2.6, kind: 'galaxy', also: ['nube de magallanes', 'nubes de magallanes', 'smc'] },
  { id: 'm42', name: 'Nebulosa de Orión', short: 'Neb. de Orión', ra: 83.82, dec: -5.39, mag: 4.0, size: 0.6, kind: 'nebula', also: ['m42', 'orion nebula'] },
  { id: 'pleiades', name: 'Pléyades (Siete Cabrillas)', short: 'Pléyades', ra: 56.75, dec: 24.12, mag: 1.6, size: 1.0, kind: 'cluster', also: ['pleyades', 'siete cabrillas', 'cabrillas', 'm45'] },
  { id: 'omegacen', name: 'Omega Centauri', short: 'Omega Centauri', ra: 201.7, dec: -47.48, mag: 3.7, size: 0.5, kind: 'cluster', also: ['omega centauri', 'ngc 5139'] },
  { id: 'carina', name: 'Nebulosa de Carina', short: 'Neb. de Carina', ra: 161.27, dec: -59.87, mag: 1.0, size: 0.7, kind: 'nebula', also: ['eta carinae', 'ngc 3372'] },
  { id: '47tuc', name: '47 Tucanae', short: '47 Tuc', ra: 6.02, dec: -72.08, mag: 4.1, size: 0.3, kind: 'cluster', also: ['47 tucanae', 'ngc 104'] },
  { id: 'coalsack', name: 'Saco de Carbón', short: 'Saco de Carbón', ra: 193.0, dec: -62.7, mag: 6.0, size: 3.0, kind: 'dark', also: ['saco de carbon', 'coalsack'] },
];

/** Celestial poles as selectable "objects": very useful for orientation in the south. */
export const POLES = [
  { id: 'polo-sur', name: 'Polo sur celeste', ra: 0, dec: -90, also: ['polo sur', 'polo celeste'] },
  { id: 'polo-norte', name: 'Polo norte celeste', ra: 0, dec: 90, also: ['polo norte'] },
];

/** Well-known figures: the only constellation names kept when the view is zoomed far out. */
export const FEATURED_CONSTELLATIONS = new Set([
  'Cru', 'Cen', 'Sco', 'Ori', 'CMa', 'Car', 'Sgr', 'Tau', 'Leo', 'Gem', 'Lyr', 'Aql', 'Cyg', 'UMa',
  'Vir', 'Eri', 'Gru', 'Pav', 'Tuc', 'Hya', 'Cap', 'Peg',
]);

/** Everyday Spanish names that differ from the catalog's IAU proper name. */
const NAME_OVERRIDES = new Map([[71683, 'Alfa Centauri']]); // IAU: Rigil Kentaurus
/** Stars whose label would sit on top of a brighter neighbour (Toliman is 4" from Alfa Centauri). */
const HIDDEN_LABELS = new Set([71681]);

/** Extra common names -> HIP. */
const STAR_ALIASES = [
  [26311, ['tres marias', 'las tres marias', 'cinturon de orion', 'alnilam']],
  [71683, ['alfa centauri', 'alpha centauri', 'alfa del centauro', 'toliman', 'rigil kentaurus']],
  [104382, ['sigma octantis', 'estrella polar sur', 'polar austral']],
  [11767, ['estrella polar', 'polaris']],
  [60718, ['acrux', 'alfa crucis', 'cruz del sur alfa']],
  [32349, ['sirio', 'sirius', 'estrella del perro']],
  [30438, ['canopo', 'canopus']],
];

/** B-V colour index -> sRGB, piecewise-linear through typical star colours. */
const BV_STOPS = [
  [-0.4, [155, 176, 255]],
  [0.0, [202, 216, 255]],
  [0.3, [248, 247, 255]],
  [0.6, [255, 244, 232]],
  [0.9, [255, 221, 180]],
  [1.4, [255, 189, 111]],
  [2.0, [255, 160, 90]],
];
export function bvToRgb(bv) {
  const v = Number.isFinite(bv) ? bv : 0.6;
  if (v <= BV_STOPS[0][0]) return BV_STOPS[0][1];
  for (let i = 1; i < BV_STOPS.length; i++) {
    const [b1, c1] = BV_STOPS[i];
    if (v <= b1) {
      const [b0, c0] = BV_STOPS[i - 1];
      const t = (v - b0) / (b1 - b0);
      return c0.map((x, k) => Math.round(x + (c1[k] - x) * t));
    }
  }
  return BV_STOPS[BV_STOPS.length - 1][1];
}

export const COLOR_BUCKETS = 32;
export const bucketColor = (i) => bvToRgb(-0.4 + (2.4 * i) / (COLOR_BUCKETS - 1));
const bucketOf = (bv) => {
  const v = Number.isFinite(bv) ? bv : 0.6;
  return Math.max(0, Math.min(COLOR_BUCKETS - 1, Math.round(((v + 0.4) / 2.4) * (COLOR_BUCKETS - 1))));
};

/** Build the in-memory catalog from the parsed JSON files in public/data. */
export function buildCatalog(raw) {
  const rows = raw.stars; // [ra, dec, mag, bv, hip]
  const n = rows.length;
  const vec = new Float32Array(n * 3);
  const mag = new Float32Array(n);
  const bucket = new Uint8Array(n);
  const hip = new Int32Array(n);
  const hipIndex = new Map();
  for (let i = 0; i < n; i++) {
    const [ra, dec, m, bv, h] = rows[i];
    const v = equatorialVector(ra, dec);
    vec[i * 3] = v[0];
    vec[i * 3 + 1] = v[1];
    vec[i * 3 + 2] = v[2];
    mag[i] = m;
    bucket[i] = bucketOf(bv);
    hip[i] = h;
    hipIndex.set(h, i);
  }

  const constellations = new Map();
  for (const c of raw.constellations) {
    constellations.set(c.id, { ...c, vec: equatorialVector(c.ra, c.dec) });
  }

  const lines = [];
  for (const [id, segs] of Object.entries(raw.lines)) {
    for (const seg of segs) {
      const pts = new Float32Array(seg.length * 3);
      seg.forEach(([ra, dec], k) => pts.set(equatorialVector(ra, dec), k * 3));
      lines.push({ id, pts });
    }
  }

  const mw = raw.milkyway.map((rings) =>
    rings.map((flat) => {
      const pts = new Float32Array((flat.length / 2) * 3);
      for (let k = 0; k < flat.length / 2; k++) pts.set(equatorialVector(flat[k * 2], flat[k * 2 + 1]), k * 3);
      return pts;
    }),
  );

  const dso = DEEP_SKY.map((o) => ({ ...o, vec: equatorialVector(o.ra, o.dec) }));
  const names = raw.names;

  const catalog = {
    count: n, rows, vec, mag, bucket, hip, hipIndex, names,
    constellations, lines, mw, dso, poles: POLES,
  };

  /** Display name for a star: proper name, else "β Crucis" style, else "HIP n". */
  catalog.starName = (i) => {
    const nm = names[hip[i]];
    if (!nm) return `HIP ${hip[i]}`;
    const [proper, bayer, con] = nm;
    if (NAME_OVERRIDES.has(hip[i])) return NAME_OVERRIDES.get(hip[i]);
    if (proper) return proper;
    const gen = constellations.get(con)?.gen;
    return bayer && gen ? `${bayer} ${gen}` : `HIP ${hip[i]}`;
  };
  /** Designation such as "α Crucis" when the star also has a proper name. */
  catalog.starDesignation = (i) => {
    const nm = names[hip[i]];
    if (!nm || !nm[1]) return '';
    if (NAME_OVERRIDES.has(hip[i])) return `${nm[0]} (${nm[1]} ${constellations.get(nm[2])?.gen || ''})`.trim();
    const gen = constellations.get(nm[2])?.gen;
    return gen ? `${nm[1]} ${gen}` : '';
  };
  catalog.hasProperName = (i) => Boolean(names[hip[i]]?.[0]);
  /** Text drawn next to the star in the sky; '' means leave it unlabelled. */
  catalog.labelName = (i) => (HIDDEN_LABELS.has(hip[i]) ? '' : catalog.starName(i));

  /** Static descriptor for star index i (alt/az are added by the sky engine). */
  catalog.starDescriptor = (i) => {
    const nm = names[hip[i]] || ['', '', ''];
    const con = constellations.get(nm[2]);
    const row = rows[i];
    return {
      type: 'star',
      id: `hip:${hip[i]}`,
      hip: hip[i],
      index: i,
      name: catalog.starName(i),
      designation: catalog.starDesignation(i),
      bayer: nm[1],
      constellation: nm[2],
      constellationName: con?.es || '',
      mag: row[2],
      bv: row[3],
      ra: row[0],
      dec: row[1],
    };
  };

  catalog.search = buildSearch(catalog);
  return catalog;
}

function buildSearch(catalog) {
  const entries = [];
  const add = (keys, ref, label, sub, weight) =>
    entries.push({ keys: [...new Set(keys.map(normalize).filter(Boolean))], ref, label, sub, weight });

  add(['sol', 'sun'], { type: 'sun', id: 'sun' }, 'Sol', 'Nuestra estrella', -30);
  add(['luna', 'moon'], { type: 'moon', id: 'moon' }, 'Luna', 'Nuestro satélite', -29);
  for (const p of PLANETS) add([p.name, p.body], { type: 'planet', id: p.id }, p.name, 'Planeta', -20);

  for (let i = 0; i < catalog.count; i++) {
    const nm = catalog.names[catalog.hip[i]];
    if (!nm || (!nm[0] && catalog.mag[i] > 4.6)) continue;
    const keys = [];
    if (nm[0]) keys.push(nm[0]);
    const con = catalog.constellations.get(nm[2]);
    if (nm[1] && con) {
      const letter = nm[1].replace(/[0-9]/g, '');
      const sub = nm[1].replace(/[^0-9]/g, '');
      for (const g of GREEK[letter] || []) {
        keys.push(`${g}${sub ? ` ${sub}` : ''} ${con.es}`, `${g}${sub ? ` ${sub}` : ''} ${con.la}`, `${g} ${con.gen}`);
      }
      keys.push(`${nm[1]} ${con.gen}`);
    }
    const alias = STAR_ALIASES.find(([h]) => h === catalog.hip[i]);
    if (alias) keys.push(...alias[1]);
    if (!keys.length) continue;
    add(keys, { type: 'star', index: i }, catalog.starName(i), con ? `Estrella · ${con.es}` : 'Estrella', catalog.mag[i]);
  }
  for (const c of catalog.constellations.values()) {
    add([c.es, c.la, c.gen], { type: 'constellation', id: c.id }, c.es, 'Constelación', 3);
  }
  for (const o of catalog.dso) add([o.name, o.short, ...o.also], { type: 'dso', id: o.id }, o.name, 'Objeto del cielo profundo', 4);
  for (const p of catalog.poles) add([p.name, ...p.also], { type: 'pole', id: p.id }, p.name, 'Punto de referencia', -5);

  /** @returns {{ref, label, sub}[]} best matches first */
  return (query, limit = 8) => {
    const q = normalize(query);
    if (!q) return [];
    const scored = [];
    for (const e of entries) {
      let best = Infinity;
      for (const k of e.keys) {
        if (k === q) best = Math.min(best, 0);
        else if (k.startsWith(q)) best = Math.min(best, 1);
        else if (k.split(' ').some((w) => w.startsWith(q))) best = Math.min(best, 2);
        else if (q.length >= 3 && k.includes(q)) best = Math.min(best, 3);
      }
      if (best < Infinity) scored.push({ e, score: best * 100 + e.weight });
    }
    scored.sort((a, b) => a.score - b.score);
    return scored.slice(0, limit).map(({ e }) => ({ ref: e.ref, label: e.label, sub: e.sub }));
  };
}

/** Load the JSON data files (browser). */
export async function loadCatalog(base = './data/') {
  const get = (f) => fetch(base + f).then((r) => {
    if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
    return r.json();
  });
  const [stars, names, constellations, lines, milkyway] = await Promise.all([
    get('stars.json'), get('names.json'), get('constellations.json'), get('constellation-lines.json'), get('milkyway.json'),
  ]);
  return buildCatalog({ stars, names, constellations, lines, milkyway });
}
