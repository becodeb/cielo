# Cielo

App gratuita (PWA) para aprender el cielo de noche desde tu casa: apuntás el celu al cielo y ves qué estrella, planeta o satélite es, con constelaciones, Luna, planetas y satélites en vivo. Pensada para el hemisferio sur (Argentina).

## Correr

```sh
node server.js          # http://localhost:3000  (PORT=3871 para otro puerto)
node --test             # tests
```

- Node 22+, sin dependencias ni build.
- `GET /health` responde `ok`. `GET /api/tle` devuelve los TLE de CelesTrak (`visual` + `stations`), cacheados en memoria y en `DATA_DIR` (por defecto `./data`), con refresco cada 6 h como máximo y datos viejos si CelesTrak falla.
- Los sensores del celu y la geolocalización necesitan HTTPS (o `localhost`).
- Docker: `docker build -t cielo . && docker run -p 3000:3000 -v cielo-data:/data cielo`.

## Datos y librerías

- `public/data/` se genera con `node tools/build-data.mjs` a partir de los datos de [d3-celestial](https://github.com/ofrohn/d3-celestial) (Olaf Frohn, licencia BSD-3, ver `public/data/LICENSE-d3-celestial.txt`). Bajá `stars.6.json`, `starnames.json`, `constellations.json`, `constellations.lines.json`, `mw.json` y `LICENSE` de su carpeta `data/` a `~/.cache/cielo-dl` (o pasá el directorio como primer argumento). La salida es determinista.
- `public/vendor/astronomy-engine` (MIT, Don Cross) y `public/vendor/satellite.js` (MIT, SGP4) están copiadas de npm sin modificar, con sus licencias.
- Órbitas: [CelesTrak](https://celestrak.org) (datos GP públicos).

## Estructura

```
server.js            servidor estático + proxy de TLE
tools/build-data.mjs d3-celestial -> public/data
public/              la app (ES modules, sin build)
docs/extension-api.md cómo enchufar capas y paneles
test/                node --test
```
