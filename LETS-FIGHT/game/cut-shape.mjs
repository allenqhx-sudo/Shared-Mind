// Holes in the page come in three shapes, all kept in room.craters:
//   a bomb crater   {x, y, r}                         (a ragged circle, crater-shape.mjs)
//   a ray's trench  {kind: "line", x, x2, y, r}       (x to x2 at height y, r above and below)
//   a sword's fan   {kind: "fan", x, y, r, a0, a1}    (centred on the hand, r long, angles a0..a1)
// Physics, the painted page and the canvas shading all ask this module about them.
import {craterPoints, craterReach} from "./crater-shape.mjs";

const hash = (i, seed) => { const v = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453; return v - Math.floor(v); };
const finite = v => Number.isFinite(v);

export function isCut(c) {
  if (!c || typeof c !== "object" || ![c.x, c.y, c.r].every(finite) || c.r <= 0) return false;
  if (c.kind === "line") return finite(c.x2);
  if (c.kind === "fan") return finite(c.a0) && finite(c.a1) && Math.abs(c.a1 - c.a0) < Math.PI;
  return c.kind === undefined;
}
export const sameCut = (a, b) => a.x === b.x && a.y === b.y && a.r === b.r && a.kind === b.kind && a.x2 === b.x2 && a.a0 === b.a0 && a.a1 === b.a1;

// The box around a cut, in world coordinates.
export function cutBounds(c) {
  if (c.kind === "line") return {left: Math.min(c.x, c.x2), right: Math.max(c.x, c.x2), top: c.y - c.r - 2, bottom: c.y + c.r + 2};
  if (c.kind === "fan") {
    const pts = fanOutline(c);
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return {left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys)};
  }
  const reach = craterReach(c);
  return {left: c.x - reach, right: c.x + reach, top: c.y - reach, bottom: c.y + reach};
}

function fanOutline(c, top = 0) {
  const pts = [[c.x, c.y - top]], n = Math.max(8, Math.round(Math.abs(c.a1 - c.a0) * c.r / 10));
  for (let i = 0; i <= n; i++) {
    const a = c.a0 + (c.a1 - c.a0) * i / n, rr = c.r * (1 + (hash(i, c.r + c.x) - .5) * .05);
    pts.push([Math.round((c.x + Math.cos(a) * rr) * 100) / 100, Math.round((c.y - top + Math.sin(a) * rr) * 100) / 100]);
  }
  return pts;
}
// The drawn outline, with a little raggedness on the long edges. `top` shifts it up.
export function cutPoints(c, top = 0) {
  if (c.kind === "line") {
    const a = Math.min(c.x, c.x2), b = Math.max(c.x, c.x2), y = c.y - top, pts = [];
    // a few ragged points only: the whole page is clipped by this outline
    for (let x = a; x < b; x += 32) pts.push([x, y - c.r + (hash(x, c.y) > .6 ? 2 : 0)]);
    pts.push([b, y - c.r], [b, y + c.r]);
    for (let x = b; x > a; x -= 32) pts.push([x, y + c.r - (hash(x + 1, c.y) > .6 ? 2 : 0)]);
    pts.push([a, y + c.r]);
    return pts;
  }
  if (c.kind === "fan") return fanOutline(c, top);
  return craterPoints(c, top);
}

// The part of the column at x that the cut removes, as [top, bottom], or null.
export function cutSpan(c, x) {
  if (c.kind === "line") {
    if (x < Math.min(c.x, c.x2) || x > Math.max(c.x, c.x2)) return null;
    return [c.y - c.r, c.y + c.r];
  }
  const square = c.r * c.r - (x - c.x) ** 2;
  if (square <= 0) return null;
  const depth = Math.sqrt(square);
  let top = c.y - depth, bottom = c.y + depth;
  if (c.kind === "fan") {
    // Inside the wedge: on the correct side of both of its edge rays (the wedge is under half a turn).
    const lo = Math.min(c.a0, c.a1), hi = Math.max(c.a0, c.a1), dx = x - c.x;
    for (const [a, sign] of [[lo, 1], [hi, -1]]) {
      const ux = Math.cos(a), uy = Math.sin(a);
      // sign * (ux*dy - uy*dx) >= 0  →  a bound on dy
      const k = sign * ux, rest = -sign * uy * dx;
      if (Math.abs(k) < 1e-9) { if (rest < 0) return null; continue; }
      const bound = -rest / k;
      if (k > 0) top = Math.max(top, c.y + bound); else bottom = Math.min(bottom, c.y + bound);
    }
  }
  return top < bottom ? [top, bottom] : null;
}
export function inCut(c, x, y) {
  const span = cutSpan(c, x);
  return !!span && y > span[0] && y < span[1];
}
// Whether a rectangle (a tile) may touch the cut.
export function touches(tile, c) {
  if (c.kind === undefined) {
    const x = Math.max(tile.x, Math.min(tile.x + tile.w, c.x)), y = Math.max(tile.y, Math.min(tile.y + tile.h, c.y));
    return (x - c.x) ** 2 + (y - c.y) ** 2 < c.r ** 2;
  }
  const b = cutBounds(c);
  return tile.x < b.right && tile.x + tile.w > b.left && tile.y < b.bottom && tile.y + tile.h > b.top;
}

// The stretches of the horizontal line at height y, between x0 and x1, that the cut
// takes away: [[left, right], ...]. Used to clip a platform's drawn edge exactly
// where its material is gone, and nowhere else.
export function cutGapsAtY(c, y, x0, x1) {
  if (c.kind === undefined) {
    const dy = y - c.y;
    if (Math.abs(dy) >= c.r) return [];
    const dx = Math.sqrt(c.r * c.r - dy * dy);
    return c.x + dx > x0 && c.x - dx < x1 ? [[c.x - dx, c.x + dx]] : [];
  }
  if (c.kind === "line") {
    if (Math.abs(y - c.y) >= c.r) return [];
    const a = Math.min(c.x, c.x2), b = Math.max(c.x, c.x2);
    return b > x0 && a < x1 ? [[a, b]] : [];
  }
  // a fan: walk the line in 2 px steps
  const b = cutBounds(c), gaps = [];
  if (y < b.top || y > b.bottom) return gaps;
  let open = null;
  for (let x = Math.max(x0, Math.floor(b.left)); x <= Math.min(x1, Math.ceil(b.right)) + 2; x += 2) {
    const inside = inCut(c, x, y);
    if (inside && open === null) open = x;
    if (!inside && open !== null) { gaps.push([open, x]); open = null; }
  }
  if (open !== null) gaps.push([open, Math.min(x1, b.right)]);
  return gaps;
}
