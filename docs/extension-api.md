# Extension API

Cielo is vanilla ES modules. New features plug into the running app instead of editing the core files.

## Loading a feature

Add the module path to `public/js/plugins.js`:

```js
export const plugins = ['./satellites.js'];
```

The module exports `install(app)` (may be async). A failing plugin is logged and skipped. `window.cielo` is the same `app` object (useful in the console and in browser tests).

## Layers: draw on the sky

```js
const remove = app.registerLayer({
  id: 'satellites',
  order: 55,                      // 0-59 under bodies, 60-79 over bodies, >=80 over the ground (default 50)
  animated: true,                 // redraw continuously while in live mode (moving objects)
  draw(ctx, view, project) {},    // CSS pixels; ctx is saved/restored for you
  hitTest(x, y, view, project) {  // optional, called on taps
    return { descriptor, dist };  // dist in px; smaller wins; optional `bonus` px
  },
});
```

- `project(az, alt)` -> `[x, y]` or `null` if behind the viewer. Degrees; az from North through East.
- `project.radec(raDeg, decDeg)` -> same, for J2000 coordinates. `project.enu(e, n, u)` for unit vectors (East, North, Up).
- `view`: `{az, alt, roll, fov, width, height, dpr, pxPerDeg, date, lat, lon, sunAlt, limitMag, settings, basis}`. `view.date` is refreshed at 1 Hz in live mode; for smooth motion call `app.time()` inside `draw` (the real "now" when live, the chosen instant otherwise).
- Compute alt/az for your own objects with `astro.js` (`equatorialToHorizontal`, `Astronomy` re-export) or satellite.js (`public/vendor/satellite.js/satellite.es.js`).
- Descriptor (what `select`, `showInfo` and the find-arrow use): `{type, id, name, mag?, alt, az, ...}`. Add `locate: () => ({alt, az})` for moving objects so the reticle and arrow follow them. Types the card knows: `star planet sun moon constellation dso pole satellite`; anything else shows name, position and `mag`.

## Panels (tabs)

```js
app.registerPanel({
  id: 'satellites',        // re-registering a stub id (tonight, satellites, learn) replaces it
  title: 'Satélites',
  icon: 'sat',             // sky | moon | sat | book | search | ar | dot, or an inline SVG string
  order: 30,
  render(container, app) { /* build DOM */ return () => { /* optional cleanup on close */ }; },
});
app.openPanel('satellites'); app.closePanel();
```

`render` runs every time the panel opens, with an empty container. Selecting an object closes the sheet so the sky is visible.

## Events

`const off = app.on(name, fn)`, `app.off(name, fn)`, `app.emit(name, payload)`.

| event | payload |
| --- | --- |
| `ready` | after plugins loaded |
| `tick` | `Date`, every second in live mode |
| `time` | `{date, live}` when the time changes |
| `location` | `{name, lat, lon}` |
| `view` | `{az, alt, roll, fov}` on every view change |
| `select` | descriptor or `null` |
| `select:update` | selected descriptor with refreshed alt/az |
| `settings` | `{key, value}` |
| `ar` | `{active, state, ...}` (see AR) |
| `panels`, `panel:open`, `panel:close`, `info:show`, `info:hide`, `toast` | UI plumbing |

## State and actions

- `app.settings`: persisted, assign to change (`app.settings.limitMag = 4.5` redraws and emits `settings`). Keys: `limitMag` (default 6), `showConstellations`, `showStarNames`, `showPlanets`, `showMilkyWay`, `showGrid`, `showGround`, `realisticSky`, `redMode`, `declination` (`'auto'` or degrees east).
- `app.select(descriptor | null, {info = true})`: sets the selection (reticle, find-arrow) and opens the info card.
- `app.showInfo(descriptor)` / `app.hideInfo()`: only the card.
- `app.goTo(descriptor)`: select and centre the view (in AR only the arrow guides).
- `app.registerInfoProvider((descriptor, app) => extra)`: enrich cards. Return `null`, a string, a DOM `Node`, `{title, body}`, an array of those, or a promise. Strings are rendered as text (never HTML).
- `app.date`, `app.isLive`, `app.time()`, `app.setDate(date, {live})`, `app.shiftTime(ms)`, `app.goLive()`.
- `app.location`, `app.setLocation({name, lat, lon})`, `app.locate()` (geolocation promise).
- `app.search(query, limit)`: `[{ref, label, sub}]`; `app.sky.describe(ref)` makes a descriptor.
- `app.toast(text)`; `app.catalog` (stars, names, constellations); `app.sky` (renderer: `view`, `setView`, `animateTo`, `locate`, `screenOfDescriptor`, `pickAt`).

## AR

`app.ar.active`, `app.ar.state` (`off | starting | on | unavailable`), `app.ar.compass` (`absolute | ios | relative | null`), `app.ar.toggle()`, `app.ar.enable()` (call it from a tap: iOS asks for sensor permission there), `app.ar.disable()`, `app.ar.declination()` (degrees east, from the model or `settings.declination`).

While active the view follows the phone (`app.sky.view` holds the live `{az, alt, roll}`; `fov` is set to 70 and restored on exit) and dragging fine-tunes the heading instead of panning. The `ar` event carries `{active, state, compass, declination, note}`. Without HTTPS or sensors `enable()` shows a toast and stays in drag mode.

Pure helpers for tests and other features: `orientation.js` (`deviceToView(alpha, beta, gamma, screenAngle)` -> `{az, alt, roll}`), `geomag.js` (`declination(lat, lon, date)`), `find.js` (`findHint(view, target, ar)`).
