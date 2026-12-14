// Limiting-magnitude ladders: stars of decreasing brightness close together, so one
// area of the sky tells how faint you can see. hips match public/data/stars.json,
// magnitudes are read from the catalog. `anchor` is the area's name for the user; `con` its constellation
// (used to check what is high enough at the chosen date). Ordered from brightest to faintest.
export default [
  { id: 'orion', name: 'Orión', con: 'Ori', where: 'Buscá las Tres Marías. Las estrellas están dentro y alrededor del cinturón y la espada de Orión.', hips: [27366, 25281, 25247, 26237, 26736, 24450, 26624] },
  { id: 'cruz', name: 'la Cruz del Sur', con: 'Cru', where: 'Buscá la Cruz del Sur y mirá alrededor: las estrellas están en la zona de la Cruz.', hips: [59196, 56561, 60260, 63003, 64425, 60059, 61136, 62058] },
  { id: 'escorpio', name: 'Escorpio', con: 'Sco', where: 'Buscá Antares, la estrella roja. Las estrellas de prueba están en la zona del Escorpión.', hips: [78820, 81266, 82545, 81304, 79404, 83336, 79980, 81992] },
  { id: 'grulla', name: 'la Grulla', con: 'Gru', where: 'Buscá la estrella brillante Alnair, en la Grulla, hacia el sur. Las estrellas de prueba están alrededor.', hips: [112122, 108085, 112623, 111043, 109111, 112203, 112381, 112117] },
  { id: 'canmayor', name: 'el Can Mayor', con: 'CMa', where: 'Buscá Sirio. Las estrellas de prueba están en la zona del Can Mayor, al sur de Sirio.', hips: [34444, 35904, 33977, 33856, 33152, 31416, 33345, 34624, 34914] },
];
