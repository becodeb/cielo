// "Tu misión de esta noche": one concrete beginner challenge chosen from what is visible.
// ctx: {conAlt(code), starAlt(hip), planets:[{id,name}], moon:{alt, pct}, homeLimit}
export const MISSIONS = [
  { id: 'cruz', test: (c) => c.conAlt('Cru') >= 20, target: { type: 'constellation', id: 'Cru' },
    text: 'Encontrá la Cruz del Sur y usá sus brazos para ubicar el polo sur: prolongá cuatro veces y media el palo largo.' },
  { id: 'tresmarias', test: (c) => c.conAlt('Ori') >= 25, target: { type: 'star', hip: 26311 },
    text: 'Encontrá Las Tres Marías (el cinturón de Orión) y seguí la línea hacia el este hasta Sirio.' },
  { id: 'antares', test: (c) => c.conAlt('Sco') >= 25, target: { type: 'star', hip: 80763 },
    text: 'Encontrá Antares, la estrella roja del Escorpión. Fijate en su color: es rojiza.' },
  { id: 'punteras', test: (c) => c.conAlt('Cen') >= 25, target: { type: 'star', hip: 71683 },
    text: 'Encontrá Alfa y Beta Centauri, las dos “punteras” que señalan la Cruz del Sur.' },
  { id: 'arturo', test: (c) => c.conAlt('Boo') >= 25, target: { type: 'star', hip: 69673 },
    text: 'Encontrá Arturo, la estrella anaranjada más brillante del norte.' },
  { id: 'canopo', test: (c) => c.starAlt(30438) >= 25, target: { type: 'star', hip: 30438 },
    text: 'Encontrá Canopo, la segunda estrella más brillante del cielo.' },
  { id: 'planeta', test: (c) => c.planets.length > 0, target: (c) => ({ type: 'planet', id: c.planets[0].id }),
    text: (c) => `Encontrá ${c.planets[0].name}. Fijate que no titila como las estrellas.` },
  { id: 'luna', test: (c) => c.moon.alt > 10 && c.moon.pct > 5, target: { type: 'moon', id: 'moon' },
    text: 'Mirá la Luna con binoculares o con el zoom del celu: buscá los mares oscuros.' },
  { id: 'nubes', test: (c) => c.dso('lmc') >= 30 && c.moon.pct < 30 && c.homeLimit >= 5.5, target: { type: 'dso', id: 'lmc' },
    text: 'Buscá la Gran Nube de Magallanes: una nubecita clara al sur. Necesitás cielo bien oscuro.' },
  { id: 'fomalhaut', test: (c) => c.starAlt(113368) >= 40, target: { type: 'star', hip: 113368 },
    text: 'Encontrá Fomalhaut: una estrella brillante que queda sola, casi sobre tu cabeza.' },
  { id: 'sirio', test: (c) => c.starAlt(32349) >= 15, target: { type: 'star', hip: 32349 },
    text: 'Encontrá Sirio, la estrella más brillante del cielo.' },
];
const FALLBACK = { id: 'brillante', target: null, text: 'Mirá hacia el cielo y encontrá la estrella más brillante que veas. Después buscala en la app.' };

export function pickMission(ctx, done = []) {
  const ok = MISSIONS.filter((m) => m.test(ctx));
  const fresh = ok.filter((m) => !done.includes(m.id));
  const m = fresh[0] || ok[0] || FALLBACK;
  return {
    id: m.id,
    text: typeof m.text === 'function' ? m.text(ctx) : m.text,
    target: typeof m.target === 'function' ? m.target(ctx) : m.target,
    allDone: !fresh.length && ok.length > 0,
  };
}
