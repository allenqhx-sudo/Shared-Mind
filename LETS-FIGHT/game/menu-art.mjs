// The game menu's pixel art, in the top bar's style: black slabs with a white edge
// and a black outline, red blocks, white blades with a square dot, and cut-out
// "ransom" letters on tilted tiles. Everything is drawn at one key per sprite
// pixel and shown at a whole number of screen pixels each (see src/game-menu.tsx).
import {PAL, glyphRows} from "./topbar-art.mjs";
import {HEART_SMALL} from "./ui-sprites.mjs";
import {ORIGINAL, GUN} from "./hero.mjs";
import {BOMB} from "./bomb-art.mjs";

export {PAL};
const CELLS = {top: "#ff9a92", body: "#e8212b", low: "#a3121b"};

// ---- a small raster: an array of colours, null where clear --------------------
export function grid(w, h) { return {w, h, px: new Array(w * h).fill(null)}; }
function inside(points) {
  return (x, y) => {
    let hit = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i], [xj, yj] = points[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
}
function maskOf(w, h, test) {
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (test(x + 0.5, y + 0.5)) m[y * w + x] = 1;
  return m;
}
function grown(m, w, h, r) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!m[y * w + x]) continue;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < w && Y < h) out[Y * w + X] = 1;
    }
  }
  return out;
}
function paint(g, m, color) { for (let i = 0; i < m.length; i++) if (m[i]) g.px[i] = color; }
export function stampRows(g, rows, pal, x0, y0) {
  rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) {
    const v = pal[r[x]];
    if (r[x] !== "." && v) { const X = x0 + x, Y = y0 + y; if (X >= 0 && Y >= 0 && X < g.w && Y < g.h) g.px[Y * g.w + X] = v; }
  } });
}

// ---- slabs ----------------------------------------------------------------------
// A four-sided slab `w` by `h` sprite pixels whose corners lean in by `lean`:
// fill, then a white edge `edge` wide, then a one-pixel black outline. `tilt` lifts
// the right end of the top edge, like the MENU button's black wedge.
export function slab(w, h, {fill = PAL.K, edge = PAL.W, edgeW = 2, outline = PAL.K, lean = 3, tilt = 0, flip = false} = {}) {
  const g = grid(w, h), o = outline ? 1 : 0, e = edgeW;
  const L = flip ? 0 : lean, R = flip ? lean : 0;
  const corners = (d) => [[L + d, tilt + d], [w - R - d, d], [w - lean + R - d, h - d], [lean - L + d, h - d]];
  const outer = maskOf(w, h, inside(corners(0)));
  const mid = maskOf(w, h, inside(corners(o)));
  const core = maskOf(w, h, inside(corners(o + e)));
  if (outline) paint(g, outer, outline);
  paint(g, mid, edge);
  paint(g, core, fill);
  return g;
}

// A white blade across a section: thick on the left, tapering to a point, with the
// banner's square dot after it, both leaning like the "!" on the health banner.
export function blade(w, {color = PAL.W, outline = PAL.K} = {}) {
  const h = 7, g = grid(w, h);
  const end = w - 8;
  const body = maskOf(w, h, inside([[2, 2], [end, 3], [end - 1, 4], [1, 5]]));
  const dot = maskOf(w, h, inside([[end + 3, 2], [end + 6, 2], [end + 5, 5], [end + 2, 5]]));
  const both = body.map((v, i) => v | dot[i]);
  paint(g, grown(both, w, h, 1), outline);
  paint(g, both, color);
  return g;
}

// ---- keys and icons -------------------------------------------------------------
// A key cap with a doubled letter from the top bar's pixel font.
export function keycap(label) {
  const rows = glyphRows(label.toUpperCase(), "K");
  const gw = rows[0].length * 2, w = Math.max(14, gw + 8), h = 16, g = grid(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
    const corner = (x === 0 || x === w - 1) && (y === 0 || y === h - 1);
    if (corner) continue;
    g.px[y * w + x] = edge ? PAL.K : y >= h - 4 ? PAL.f : y === 1 ? PAL.w : PAL.W;
  }
  const x0 = Math.floor((w - gw) / 2), y0 = 2;
  rows.forEach((r, y) => [...r].forEach((v, x) => {
    if (v === ".") return;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) g.px[(y0 + y * 2 + dy) * w + x0 + x * 2 + dx] = PAL.K;
  }));
  return g;
}
export function heartIcon() {
  const g = grid(HEART_SMALL[0].length, HEART_SMALL.length);
  stampRows(g, HEART_SMALL, {...PAL, G: PAL.M, B: PAL.W}, 0, 0);
  return g;
}
export function gunIcon() { const g = grid(GUN[0].length, GUN.length); stampRows(g, GUN, ORIGINAL, 0, 0); return g; }
export function bombIcon() { const g = grid(BOMB[0].length, BOMB.length); stampRows(g, BOMB, ORIGINAL, 0, 0); return g; }
// Health cells as on the top bar: `n` of `total` full, the rest dark.
export function cells(n = 6, total = 6) {
  const cw = 6, gap = 1, w = total * (cw + gap) + 3, h = 11, g = grid(w, h);
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) g.px[y * w + x] = PAL.K;
  for (let i = 0; i < total; i++) for (let x = 0; x < cw; x++) for (let y = 0; y < 7; y++) {
    const X = 2 + i * (cw + gap) + x, Y = 2 + y;
    g.px[Y * w + X] = i < n ? (y === 0 ? CELLS.top : y >= 5 ? CELLS.low : CELLS.body) : PAL.E;
  }
  return g;
}

// ---- cut-out letters -------------------------------------------------------------
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
// Each letter of `text` is drawn in Inter Black at `cap` sprite pixels tall, made
// crisp (no half-covered pixels), tilted a little and lifted or dropped a pixel or
// two. Some letters sit on a white tile (black letter), the rest are white with a
// black outline, as on the MENU button. Needs a 2D canvas and Inter loaded; returns
// null otherwise.
export function ransom(text, {cap = 11, seed = 1, tiles = 0.45, letter = PAL.W, ink = PAL.K, paper = PAL.W, doc = globalThis.document} = {}) {
  const make = (w, h) => {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
    const c = doc?.createElement?.("canvas"); if (c) { c.width = w; c.height = h; } return c;
  };
  // Latin capitals are about 0.73 em tall; CJK characters fill about 0.86 em.
  const em = Math.round(cap / 0.727), S = Math.ceil(cap * 3.4);
  const scratch = make(S, S), c = scratch?.getContext?.("2d", {willReadFrequently: true});
  if (!c) return null;
  const pieces = [];
  let i = 0;
  for (const ch of text) {
    if (ch === " ") { pieces.push({space: Math.round(cap * 0.45)}); i++; continue; }
    const tiled = hash(i, seed) < tiles, turn = (hash(i, seed + 3) - 0.5) * 0.26;
    const lift = Math.round((hash(i, seed + 7) - 0.5) * 3);
    const grab = (draw) => {
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, S, S);
      c.translate(S / 2, S / 2); c.rotate(turn); draw();
      return c.getImageData(0, 0, S, S).data;
    };
    const cjk = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch);
    c.font = `900 ${cjk ? Math.round(cap / 0.86) : em}px Inter, "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif`;
    c.textAlign = "center"; c.textBaseline = "alphabetic";
    const m = c.measureText(ch);
    const baseline = cjk ? cap * 0.62 : cap / 2;
    const glyph = grab(() => { c.fillStyle = "#000"; c.fillText(ch, 0, baseline); });
    const pad = Math.max(2, Math.round(cap * 0.18));
    const gw = Math.ceil(m.actualBoundingBoxLeft + m.actualBoundingBoxRight);
    const tile = tiled ? grab(() => { c.fillStyle = "#000"; c.fillRect(-gw / 2 - pad, (cjk ? -0.58 : -0.5) * cap - pad, gw + pad * 2, (cjk ? 1.16 : 1) * cap + pad * 2); }) : null;
    const on = (data, x, y) => data[(y * S + x) * 4 + 3] >= 128;
    let x0 = S, y0 = S, x1 = -1, y1 = -1;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (on(glyph, x, y) || (tile && on(tile, x, y))) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (x1 < 0) { i++; continue; }
    // one pixel of room all round for the outline
    const w = x1 - x0 + 3, h = y1 - y0 + 3, g = grid(w, h), body = new Uint8Array(w * h), ink1 = new Uint8Array(w * h);
    for (let y = 0; y < h - 2; y++) for (let x = 0; x < w - 2; x++) {
      const k = (y + 1) * w + x + 1;
      if (on(glyph, x0 + x, y0 + y)) ink1[k] = 1;
      if (tile ? on(tile, x0 + x, y0 + y) : ink1[k]) body[k] = 1;
    }
    paint(g, grown(body, w, h, 1), ink);
    if (tile) { paint(g, body, paper); paint(g, ink1, ink); } else paint(g, ink1, letter);
    // where the letter's own baseline sits inside this piece
    pieces.push({g, base: Math.round(S / 2 + (cjk ? cap * 0.5 : baseline)) - y0 + 1, lift, tiled, gap: cjk ? 2 : 0});
    i++;
  }
  const overlap = 1;
  const width = pieces.reduce((n, p) => n + (p.space ?? p.g.w - overlap + p.gap), overlap);
  const above = Math.max(...pieces.filter(p => p.g).map(p => p.base - p.lift));
  const below = Math.max(...pieces.filter(p => p.g).map(p => p.g.h - p.base + p.lift));
  const out = grid(width, above + below);
  let x = 0;
  for (const p of pieces) {
    if (p.space) { x += p.space; continue; }
    const top = above - p.base + p.lift;
    // tiles first, so a white letter beside a tile keeps its outline on top
    for (let y = 0; y < p.g.h; y++) for (let k = 0; k < p.g.w; k++) {
      const v = p.g.px[y * p.g.w + k];
      if (v && (!out.px[(top + y) * out.w + x + k] || v !== ink)) out.px[(top + y) * out.w + x + k] = v;
    }
    x += p.g.w - overlap + p.gap;
  }
  return out;
}

// ---- output -----------------------------------------------------------------------
// Draws a raster `px` screen pixels per sprite pixel.
export function drawGrid(c, g, x = 0, y = 0, px = 2) {
  for (let r = 0; r < g.h; r++) for (let k = 0; k < g.w;) {
    const v = g.px[r * g.w + k], s = k;
    while (k < g.w && g.px[r * g.w + k] === v) k++;
    if (v) { c.fillStyle = v; c.fillRect((x + s) * px, (y + r) * px, (k - s) * px, px); }
  }
}
// A raster as a small image at one canvas pixel per sprite pixel, for CSS to scale up
// with image-rendering: pixelated.
export function gridURL(g, doc = globalThis.document) {
  const canvas = doc?.createElement?.("canvas"), c = canvas?.getContext?.("2d");
  if (!c) return null;
  canvas.width = g.w; canvas.height = g.h;
  drawGrid(c, g, 0, 0, 1);
  try { return canvas.toDataURL("image/png"); } catch { return null; }
}

// A mouse with its wheel picked out in magenta, for "scroll to explore".
export function mouseIcon() {
  const rows = [
    "..KKKKK..",
    ".KWWKWWK.",
    "KWWWMWWWK",
    "KWWWMWWWK",
    "KWWWKWWWK",
    "KKKKKKKKK",
    "KWWWWWWWK",
    "KWWWWWWWK",
    "KWWWWWWWK",
    "KfWWWWWfK",
    ".KffffK..",
    "..KKKKK..",
  ].map(r => r.padEnd(9, "."));
  rows[10] = ".KfffffK.";
  const g = grid(9, rows.length);
  stampRows(g, rows, PAL, 0, 0);
  return g;
}
