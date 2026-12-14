// Module Web Worker: predicts visible satellite passes off the UI thread.
// Messages in:  {job, sats: [{id,name,line1,line2}], lat, lon, startMs, days}
// Messages out: {job, progress} while working, then {job, passes, done: true}
import { prepareSats, makeObserver, SunTrack, makeGrid, findPassesForSat } from './sat-core.js';

self.onmessage = (ev) => {
  const { job, sats, lat, lon, startMs, days = 3 } = ev.data;
  try {
    const list = prepareSats(sats);
    const obs = makeObserver(lat, lon);
    const sunTrack = new SunTrack();
    const grid = makeGrid(startMs, days, obs, sunTrack);
    const passes = [];
    let lastPost = 0;
    list.forEach((s, i) => {
      passes.push(...findPassesForSat(s, obs, sunTrack, grid));
      const now = Date.now();
      if (now - lastPost > 400) {
        lastPost = now;
        self.postMessage({ job, progress: (i + 1) / list.length });
      }
    });
    passes.sort((a, b) => a.start - b.start);
    self.postMessage({ job, passes, done: true });
  } catch (err) {
    self.postMessage({ job, error: String(err && err.message ? err.message : err), done: true });
  }
};
