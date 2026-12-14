// Sky layers for teaching: dim the sky and brighten one constellation (with star labels),
// ring a single star, and mark the ladder stars of the magnitude test.
import { figure, figureHorizontal } from './figure.js';
import { fmtMagEs } from './dom.js';

export function createHighlight(app) {
  const st = { focus: null, ring: null };
  const cat = app.catalog;

  /** focus: {code, lines=true, labels=true, dim=true} | null */
  function setFocus(focus) { st.focus = focus; app.sky.requestDraw(); }
  /** ring: {index, label?, color?} | null */
  function setRing(ring) { st.ring = ring; app.sky.requestDraw(); }
  function clear() { st.focus = null; st.ring = null; app.sky.requestDraw(); }

  app.registerLayer({
    id: 'learn-dim',
    order: 59,
    draw(ctx, view) {
      if (!st.focus || st.focus.dim === false) return;
      ctx.fillStyle = 'rgba(3,6,16,0.5)';
      ctx.fillRect(0, 0, view.width, view.height);
    },
  });

  app.registerLayer({
    id: 'learn-highlight',
    order: 61,
    draw(ctx, view, project) {
      const f = st.focus;
      if (f) {
        const fig = figure(cat, f.code);
        if (f.lines !== false) {
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = 'rgba(255,200,120,0.95)';
          ctx.shadowColor = 'rgba(255,170,60,0.6)';
          ctx.shadowBlur = 6;
          for (const seg of fig.segs) {
            ctx.beginPath();
            let prev = false;
            for (const p of seg) {
              const xy = project.radec(p.ra, p.dec);
              if (xy) { if (prev) ctx.lineTo(xy[0], xy[1]); else ctx.moveTo(xy[0], xy[1]); }
              prev = Boolean(xy);
            }
            ctx.stroke();
          }
          ctx.shadowBlur = 0;
        }
        for (const s of fig.stars) {
          const xy = project.radec(s.ra, s.dec);
          if (!xy) continue;
          const r = 3.5 + Math.max(0, 3 - s.mag) * 1.3;
          ctx.fillStyle = 'rgba(255,235,200,0.95)';
          ctx.beginPath();
          ctx.arc(xy[0], xy[1], r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,200,120,0.7)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(xy[0], xy[1], r + 4, 0, Math.PI * 2);
          ctx.stroke();
          if (f.labels !== false && s.mag < 3.2) {
            ctx.font = '600 13px system-ui, sans-serif';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(5,8,20,0.85)';
            const t = cat.starName(s.index);
            ctx.strokeText(t, xy[0] + r + 8, xy[1]);
            ctx.fillStyle = '#ffe2b0';
            ctx.fillText(t, xy[0] + r + 8, xy[1]);
          }
        }
      }
      const r = st.ring;
      if (r) {
        const row = cat.rows[r.index];
        const xy = project.radec(row[0], row[1]);
        if (xy) {
          ctx.strokeStyle = r.color || '#7fe3ff';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(xy[0], xy[1], 17, 0, Math.PI * 2);
          ctx.stroke();
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(xy[0], xy[1], 24, 0, Math.PI * 2);
          ctx.stroke();
          if (r.label) {
            ctx.font = '700 14px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.lineWidth = 4;
            ctx.strokeStyle = 'rgba(5,8,20,0.9)';
            ctx.strokeText(r.label, xy[0], xy[1] - 30);
            ctx.fillStyle = r.color || '#7fe3ff';
            ctx.fillText(r.label, xy[0], xy[1] - 30);
          }
        }
      }
    },
  });

  /**
   * Centre the view on az/alt but account for the bottom sheet: the target should land in the
   * visible band above it.
   */
  function centerOn(az, alt, fov) {
    const sky = app.sky;
    const ins = sky.insets || { top: 80, bottom: 120 };
    const H = sky.height || window.innerHeight;
    const visMid = (ins.top + (H - ins.bottom)) / 2;
    const offsetPx = H / 2 - visMid; // positive when the sheet hides the lower part
    const useFov = fov ?? sky.view.fov;
    const offsetDeg = (offsetPx / H) * useFov;
    sky.animateTo(az, Math.max(-40, Math.min(85, alt - offsetDeg)), { fov });
  }

  function frameConstellation(code) {
    const fig = figure(cat, code);
    const h = figureHorizontal(fig, app.sky.date, app.sky.lat, app.sky.lon);
    const fov = Math.max(45, Math.min(110, fig.extent * 3.4));
    centerOn(h.az, h.alt, fov);
    return h;
  }

  function frameStar(index, fov = 50) {
    const r = cat.rows[index];
    const h = app.sky.locate({ type: 'star', index });
    centerOn(h.az, h.alt, fov);
    return h;
  }

  return { setFocus, setRing, clear, centerOn, frameConstellation, frameStar, state: st, fmtMagEs };
}
