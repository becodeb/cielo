# Cielo — MVP

## Objective

A free phone app (PWA) to learn the night sky from home in Argentina: point the phone at the sky and see what is there, learn stars and constellations, understand magnitude, and see naked-eye satellites live.

## Problem / why

The user knows nothing about astronomy and wants something like Heavens-Above + a sky-map AR app, but proactive and teaching-oriented. Sky Map was close but not it. Everything must be free (no paid APIs).

## Scope

- Sky view: stars to mag 6 by brightness and color, constellation lines and Spanish names, Milky Way, Sun, Moon (phase), planets, horizon and cardinal points; drag/zoom; time travel.
- AR mode: point the phone (DeviceOrientation, iOS permission), "find object" arrow.
- Satellites: naked-eye set (CelesTrak `visual` + stations) live with SGP4, sunlit/visible flag, approximate magnitude, upcoming visible passes for home.
- Learn: "Esta noche" proactive panel (brightest star now, planets, Moon, visible constellations, next bright pass, fact of the day), object cards with curiosities, constellation lessons and quiz with progress, magnitude explainer and a limiting-magnitude test from home that filters the sky.
- Home location saved (geolocation or manual), default Buenos Aires.
- PWA installable, works offline for the sky (TLE needs network).

## Constraints

- Free data only: d3-celestial data (BSD-3, Olaf Frohn), astronomy-engine (MIT), satellite.js (MIT), CelesTrak GP data (no CORS → server proxy with cache, refresh ≥ 2 h).
- Vanilla JS ES modules, no build step; Node server without dependencies (`server.js`).
- UI and teaching content in Spanish for an Argentine user (southern-hemisphere perspective); code, identifiers, comments in English.
- Needs HTTPS for sensors/geolocation on the phone → deploy (pending user OK).

## TDD

Mode: off (no project config, no explicit choice). Functional checks: `node --test` + Playwright smoke.

## RDD

Disabled globally by the user since 2026-09-23 (memory `gentle-ai-rdd-default-on`). Ordinary checks only.

## Delivery

Strategy: ask-on-risk. Local branch `feat/mvp`; push/deploy only with user OK.

## Tasks

- [x] T01 Scaffold: server.js (static + `/api/tle` cached proxy + `/health`), data pipeline `tools/build-data.mjs`, vendored libs, tests. Route: delegated (writer W1). Commit 24beb5a.
- [x] T02 Sky engine: astro math, stereographic canvas renderer, stars/lines/names/Milky Way/planets/Moon, pan/zoom, tap selection, time control. Route: delegated (W1). Commit ba1313c.
- [x] T03 AR mode and find-object arrow. Route: delegated (W1). Commit 7b02ea3.
- [x] T04 Satellites live + pass predictions. Route: delegated (W2). Commit f27ab52.
- [x] T05 Learning: Esta noche, object cards, constellation lessons/quiz, magnitude test. Route: delegated (W3). Commits 84414cc 6b99cee d49e77a 6dd0e57.
- [x] T06 PWA (manifest, SW, icons), simplification, mobile polish, content review, smoke test. Route: delegated (single writer). Commits befe9c4 20d9eeb 28e7cd2 a920c2a.
- [x] T08 Meteor showers: calendar of major showers, radiant on sky/AR, live expected hourly rate for home (radiant altitude, Moon, limiting mag), best hour, Esta noche alert, tap counter. Requested by user 2026-12-14. Route: delegated (W2, with satellites). Commit d468f2e.
- [x] T07 Deploy to cielo.becode.com.ar. User OK 2026-12-14 (public repo). Repo becodeb/cielo (default branch feat/mvp), Coolify app tpgtfvvrkctfxvv5io0pk6sr in Becode/production, dockerfile, port 3000, no auto-deploy: `POST /deploy?uuid=...&force=true`.

## Acceptance criteria

- On a phone, AR mode follows the phone and labels match the real sky (verified against astronomy-engine positions in tests).
- ISS and bright satellites appear at correct positions; pass list shows next visible passes for home.
- Esta noche shows correct brightest visible star and planets for the current time/location.
- Limiting-magnitude test changes which stars are drawn.

## Progress

- T01–T03 done by W1 (delegated writer), checks observed: `node --test` 50/50, build-data idempotent, server smoke, headless Chromium smoke (390x844): no console errors, ~220 stars drawn, search "sirio" selects Sirius, tap selects Canopo, empty tap deselects, AR via CDP orientation override centres Sirius and says "¡Ahí está!". Real `/api/tle` smoke: 162 satellites incl. ISS (ZARYA).
- Extension API documented in docs/extension-api.md; plugins load from public/js/plugins.js.
- Not verified on a real phone: sensors, iOS permission, compass sign conventions on hardware (math is unit tested; emulation only reports a relative compass).
- Known gaps: magnetic declination model is degree 4 (about ±3°, worse in Patagonia; manual override in Cielo panel); no atmospheric refraction in rendering; the hardware compass can still be off, so dragging in AR fine-tunes heading.

- 2026-12-14 user direction: "lo más simple posible"; magnitude matching (app shows the same stars as the real sky from home) is the core; then learning stars/constellations; satellites/meteors minimal. Relayed to W2/W3.
- T04+T08 by W2, merged ff into feat/mvp: `node --test` 67/67 (parent re-ran), headless check: 159 sats, ISS pass tap selects + sets time, Gemínidas radiant drawn with rate, counter persists. Cut under simplify: pass reminders. Not verified on a real phone; magnitudes approximate (±1–2).
- T05 by W3 merged into feat/mvp (plugins.js conflict resolved by parent): 50 stars, 88 constellation one-liners, 32 lessons, 7 concepts, 64 facts; magnitude matching core (homeLimitMag default 4.0, ±0.5 adjust, guided test). Parent re-ran `node --test` 85/85 and an integrated headless smoke: 0 console errors, tonight providers iss-next:85 and meteor-tonight:95.
- Pending review: indigenous-tradition notes written from memory; label collisions (Rigil Kentaurus/Toliman).
- T06 done (checks observed): `node --test` 92/92; `scripts/smoke.mjs` 24/24 at 390x844 (first run shows only the magnitude step, tabs on one line, magnitude changes star count, search/tap/SW/offline reload, 0 console errors); docker build + run + /health + manifest OK (image removed). PWA: assets under /v/<build>/ (build = hash of public/), SW at /sw?b=<build>, network-first HTML and /api/tle. Simplified: Cielo tab = Veo menos/más + todas las estrellas + test + constelaciones + modo rojo, rest under Ajustes avanzados; top bar "Casa · hasta mag 4,0" and Volver a ahora; labels placed by priority without overlap. Content review fixes in commit 28e7cd2. Not verified on a real phone: SW install/updates over HTTPS behind Cloudflare, iOS add-to-home, icon masking.
- T07 live 2026-12-14: /health 200, /api/tle 162 sats incl. ISS, `BASE=https://cielo.becode.com.ar node scripts/smoke.mjs` 24/24. Pending: real-phone check (AR sensors, iOS permission, install, SW behind Cloudflare).

## Next step

(done) W2 (T04+T08) in worktree ../cielo-wt/sky-events on branch feat/sky-events; W3 (T05) in worktree ../cielo-wt/learn on branch feat/learn; both from feat/mvp, merged back by the parent. Shared contract for Esta noche items: `(app.tonightProviders ||= []).push(fn)`.

T06 writer: PWA + simplification + polish + content fact review.
