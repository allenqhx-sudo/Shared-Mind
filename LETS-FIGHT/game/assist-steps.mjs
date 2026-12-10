// Steps that keep every part of a page climbable without a perfect jump. A double
// jump can rise about 219 pixels, but only when the second jump comes exactly at
// the top of the first; players reliably manage much less. A ledge is fine if some
// route of comfortable climbs and drops leads from it back to the top of the page;
// where none does, small floating steps are added between it and the nearest ledge
// that does, until every ledge has a way back up. They depend only on the map's tiles, so the server and every
// player work out the same ones.

export const COMFORT_RISE = 185, STEP_W = 60, STEP_H = 8, TOP_BAND = 320;
const STEP_RISE = 130;
const gapX = (a, b) => Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w);
// how far sideways a double jump carries the feet at each height (measured from the
// player simulation, as in src/page-bridges.mjs); a comfortable climb uses 80% of it
const DOUBLE = [[0, 354], [80, 317], [130, 293], [165, 274], [195, 240], [202, 145], [208, 64]];
const travel = rise => {
  for (let i = 1; i < DOUBLE.length; i++) if (rise <= DOUBLE[i][0]) {
    const [y0, d0] = DOUBLE[i - 1], [y1, d1] = DOUBLE[i];
    return d0 + (d1 - d0) * (rise - y0) / (y1 - y0);
  }
  return 0;
};
const reachX = rise => travel(rise) * 0.8 - 12;
export const comfortable = (a, b) => {
  const rise = a.y - b.y;
  return rise > 0 && rise <= COMFORT_RISE && gapX(a, b) <= reachX(rise);
};
// Walking off a ledge drops you onto one lower down, drifting sideways as you fall.
export const drop = (a, b) => b.y > a.y && gapX(a, b) <= 160 + (b.y - a.y) * 0.25;
const move = (a, b) => comfortable(a, b) || drop(a, b);

const cache = new WeakMap();
export function assistSteps(tiles) {
  if (!Array.isArray(tiles) || !tiles.length) return [];
  if (cache.has(tiles)) return cache.get(tiles);
  const ledges = tiles.filter(t => /^(?:web|step)-\d+$/.test(t.id) && t.w >= 8);
  const steps = [];
  if (ledges.length) {
    const top = Math.min(...ledges.map(t => t.y));
    const all = [...ledges];
    // ledges near the top of the page need no way further up
    const up = new Set(all.filter(t => t.y <= top + TOP_BAND));
    const grow = () => {
      let more = true;
      while (more) {
        more = false;
        for (const a of all) if (!up.has(a) && all.some(b => up.has(b) && move(a, b))) { up.add(a); more = true; }
      }
    };
    grow();
    const overlaps = s => all.some(t => s.x < t.x + t.w + 6 && s.x + s.w > t.x - 6 && s.y < t.y + t.h + 20 && s.y + s.h > t.y - 20);
    // work from the top down, so each ledge joins the climbable set nearest it
    for (const a of [...all].sort((p, q) => p.y - q.y || p.x - q.x)) {
      if (up.has(a)) continue;
      // the closest ledge above that already leads up, by climb and sideways distance
      let best = null, cost = Infinity;
      for (const b of up) {
        if (b.y >= a.y) continue;
        const c = (a.y - b.y) + gapX(a, b) * 1.4;
        if (c < cost) { cost = c; best = b; }
      }
      if (!best) continue;
      const rise = a.y - best.y, n = Math.max(1, Math.ceil(rise / STEP_RISE) - 1);
      // from a's nearer end towards best's nearer end
      const ax = best.x + best.w / 2 < a.x ? a.x : best.x > a.x + a.w ? a.x + a.w : a.x + a.w / 2;
      const bx = best.x + best.w / 2 < a.x ? best.x + best.w : best.x > a.x + a.w ? best.x : best.x + best.w / 2;
      let below = a;
      for (let k = 1; k <= n; k++) {
        const t = k / (n + 1);
        const s = {id: "assist-" + (steps.length + 1), x: Math.round(ax + (bx - ax) * t - STEP_W / 2), y: Math.round(a.y - rise * t), w: STEP_W, h: STEP_H};
        if (overlaps(s)) continue;
        steps.push(s); all.push(s);
        below = s;
      }
      void below;
      // everything joined so far now leads up through the new steps
      for (let i = steps.length - 1; i >= 0 && !up.has(steps[i]); i--) up.add(steps[i]);
      up.add(a);
      grow();
    }
  }
  cache.set(tiles, steps);
  return steps;
}
