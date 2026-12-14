// Greedy label collision avoidance: labels are offered in priority order and kept only when
// their box does not overlap one already placed. Pure, no DOM.

export function rectsOverlap(a, b, pad = 0) {
  return a[0] < b[2] + pad && a[2] + pad > b[0] && a[1] < b[3] + pad && a[3] + pad > b[1];
}

export function createLabelPlacer(pad = 2) {
  const rects = [];
  return {
    reset() { rects.length = 0; },
    /** Reserve an area (something that is drawn elsewhere) so labels avoid it. */
    block(x0, y0, x1, y1) { rects.push([x0, y0, x1, y1]); },
    /** Reserve [x0,y0,x1,y1] if free; returns whether it was. */
    tryPlace(x0, y0, x1, y1) {
      const r = [x0, y0, x1, y1];
      for (let i = 0; i < rects.length; i++) if (rectsOverlap(r, rects[i], pad)) return false;
      rects.push(r);
      return true;
    },
    get count() { return rects.length; },
  };
}

/**
 * Sort candidates {text, x, y, w, h, align, prio} by priority and return the ones that fit.
 * `blocked` are pre-reserved rects. Handy for tests.
 */
export function placeLabels(candidates, blocked = []) {
  const placer = createLabelPlacer();
  for (const b of blocked) placer.block(...b);
  const out = [];
  for (const c of [...candidates].sort((a, b) => b.prio - a.prio)) {
    const x0 = c.align === 'center' ? c.x - c.w / 2 : c.x;
    if (placer.tryPlace(x0, c.y - c.h / 2, x0 + c.w, c.y + c.h / 2)) out.push(c);
  }
  return out;
}
