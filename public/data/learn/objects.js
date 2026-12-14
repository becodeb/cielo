// Card content for non-star objects (Spanish). Keyed by the descriptor id used in the app.
export const PLANETS = {
  mercury: { que: 'El planeta más cercano al Sol y el más chico. Un día soleado ahí llega a 430 °C.', como: 'Es difícil: siempre está cerca del Sol. Buscalo bajito, justo después de que se pone el Sol o antes de que salga, cuando se aleja lo suficiente.', datos: ['Da una vuelta al Sol en solo 88 días.', 'Se parece a la Luna: tiene cráteres.'] },
  venus: { que: 'El planeta más brillante del cielo. Una atmósfera densa de nubes lo hace reflejar mucha luz del Sol.', como: 'Se ve como un “lucero” muy brillante bajito al oeste después del atardecer, o al este antes del amanecer. Nunca está lejos del Sol.', datos: ['Es el planeta más caliente: más que Mercurio, por su atmósfera.', 'Gira al revés que casi todos los planetas.', 'Los antiguos lo llamaban lucero de la mañana o de la tarde.'] },
  mars: { que: 'El planeta rojo: su suelo tiene óxido, como herrumbre.', como: 'Se ve como una estrella rojiza, que no titila. Su brillo cambia mucho según qué tan cerca esté de la Tierra.', datos: ['Tiene el volcán más grande del sistema solar, el Monte Olimpo.', 'Un día en Marte dura casi lo mismo que uno en la Tierra.'] },
  jupiter: { que: 'El planeta más grande: cabrían más de mil Tierras adentro.', como: 'Se ve como una “estrella” muy brillante y blanca-amarillenta que no titila. Con binoculares ves hasta cuatro puntitos a su lado: sus lunas más grandes.', datos: ['Tiene una tormenta, la Gran Mancha Roja, que lleva siglos.', 'Tiene más de 90 lunas conocidas.', 'Es un gigante de gas, sin suelo.'] },
  saturn: { que: 'El planeta de los anillos, hechos de hielo y rocas.', como: 'A simple vista parece una estrella amarillenta que casi no titila. Para ver los anillos hace falta un telescopio chico.', datos: ['Es tan liviano que flotaría en el agua (si existiera una pileta tan grande).', 'Tarda casi 30 años en dar una vuelta al Sol.'] },
  uranus: { que: 'Un gigante de hielo, de color celeste verdoso.', como: 'Con cielo muy oscuro apenas se ve a simple vista. Con binoculares, como un puntito celeste.', datos: ['Gira “acostado”: su eje está casi horizontal.'] },
  neptune: { que: 'El planeta más lejano, un gigante de hielo azul.', como: 'No se ve a simple vista: hace falta un telescopio.', datos: ['Tiene los vientos más rápidos del sistema solar.'] },
};
export const SUN = { que: 'Nuestra estrella: una bola de gas incandescente, a 150 millones de kilómetros.', como: 'Nunca lo mires directo, ni con binoculares ni con telescopio sin filtro especial.', datos: ['Su luz tarda unos 8 minutos en llegar.', 'Es una estrella mediana: hay muchísimas más grandes y más chicas.'] };
export const MOON = {
  que: 'El único satélite natural de la Tierra, a unos 384 mil kilómetros.',
  como: 'Salí a mirarla: con binoculares se ven cráteres y mares oscuros. Las mejores vistas son en las fases crecientes y menguantes, cerca de la línea entre luz y sombra.',
  datos: ['Siempre nos muestra la misma cara.', 'Se aleja de la Tierra unos 3,8 cm por año.', 'En el hemisferio sur la vemos “al revés” que en el norte.'],
};
export const DSO = {
  lmc: { que: 'Una galaxia pequeña, satélite de la Vía Láctea. Contiene miles de millones de estrellas.', como: 'Se ve como una nube clara y alargada, lejos de la Vía Láctea, hacia el sur. Necesitás un cielo oscuro y sin Luna.', datos: ['Está a unos 160 mil años luz.', 'Solo se ve desde el hemisferio sur y la parte baja del norte.'] },
  smc: { que: 'Otra galaxia pequeña, más chica y más lejana que la Gran Nube.', como: 'Una nubecita más tenue que la Gran Nube, cerca de Achernar y el Tucán. Necesitás un cielo oscuro.', datos: ['Está a unos 200 mil años luz.'] },
  m42: { que: 'Una nube enorme de gas donde nacen estrellas.', como: 'En Orión, en la “espada” debajo del cinturón (arriba para nosotros). Se ve como una estrella borrosa; con binoculares se nota su forma.', datos: ['Está a unos 1.300 años luz.'] },
  pleiades: { que: 'Un cúmulo de estrellas jóvenes y azuladas.', como: 'Son las “Siete Cabrillas”: un grupito de estrellas muy juntas, parecido a una cucharita. Con binoculares se ven muchas más.', datos: ['Están a unos 440 años luz.', 'Se ven a simple vista seis o siete estrellas, según el cielo.'] },
  omegacen: { que: 'El cúmulo globular más grande que vemos: millones de estrellas muy juntas.', como: 'A simple vista parece una estrella borrosa, arriba de las punteras de la Cruz del Sur.', datos: ['Está a unos 17 mil años luz.'] },
  carina: { que: 'Una nebulosa enorme de gas y polvo donde nacen estrellas; es más grande que la de Orión.', como: 'En la Carina, cerca de la Falsa Cruz. A simple vista es una mancha brillante en la Vía Láctea; con binoculares es impresionante.', datos: ['Está a unos 7.500 años luz.'] },
  '47tuc': { que: 'Un cúmulo globular brillante, con cientos de miles de estrellas.', como: 'Parece una estrella borrosa al lado de la Pequeña Nube de Magallanes, en el Tucán.', datos: ['Es el segundo cúmulo globular más brillante del cielo.'] },
  coalsack: { que: 'Una nube oscura de polvo que tapa la luz de las estrellas de atrás.', como: 'Es una mancha negra al lado de la Cruz del Sur, con forma de pera. Necesitás un cielo oscuro para verla.', datos: ['Para los incas era una perdiz, la yutu.', 'Está a unos 600 años luz.'] },
};
export const POLES = {
  'polo-sur': { que: 'El punto del cielo hacia donde apunta el eje de la Tierra. Todas las estrellas giran alrededor de él.', como: 'Prolongá cuatro veces y media el palo largo de la Cruz del Sur. En ese lugar no hay una estrella brillante, solo un punto vacío. Bajá la vista al horizonte: ahí está el sur.', datos: ['En Buenos Aires está a unos 35° sobre el horizonte, igual que tu latitud.'] },
  'polo-norte': { que: 'El punto sobre el que giran las estrellas en el hemisferio norte; ahí está Polaris.', como: 'Desde Argentina está bajo el horizonte: no se ve.', datos: [] },
};
