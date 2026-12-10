// Cut-out collage style, in pixels: letters in mixed fonts and cases on tilted tiles
// (red, black or white, each with a white border and a black outline), red brush
// strokes, handwritten red lines, and a red-and-black city under a starry sky with
// torn white edges, diagonal shards and halftone dots.
import {grid} from "./menu-art.mjs";

export const C = {
  R: "#e5001f", r: "#a30016", d: "#5c000d", D: "#2a0006", H: "#ff2a45",
  K: "#0a0809", W: "#f6f3ee", w: "#ffffff", g: "#2c282b", G: "#3d383c", s: "#6c666a",
};
const hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const make = (w, h, doc = globalThis.document) => {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = doc?.createElement?.("canvas"); if (c) { c.width = w; c.height = h; } return c;
};
const set = (g, x, y, v) => { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < g.w && y < g.h) g.px[y * g.w + x] = v; };
const get = (g, x, y) => x >= 0 && y >= 0 && x < g.w && y < g.h ? g.px[y * g.w + x] : null;

// ---- letters ----------------------------------------------------------------------
// Families, each with the share of the em its capitals fill.
export const FONTS = [
  {css: '900 {s}px Inter', cap: 0.727},
  {css: '400 {s}px Anton', cap: 0.86, upper: true},
  {css: '400 {s}px "Abril Fatface"', cap: 0.7},
  {css: '400 {s}px "Archivo Black"', cap: 0.72},
  {css: '400 {s}px "Bebas Neue"', cap: 0.7, upper: true},
];
export const COLLAGE_FONTS = ["900 20px Inter", "400 20px Anton", '400 20px "Abril Fatface"', '400 20px "Archivo Black"', '400 20px "Bebas Neue"', '400 20px "Kaushan Script"'];
const CJK = /[⺀-鿿豈-﫿＀-￯]/;
// One glyph as a mask, `cap` pixels tall, turned by `turn`.
function glyphMask(ch, cap, font, turn) {
  const cjk = CJK.test(ch), S = Math.ceil(cap * 3.6), cv = make(S, S), c = cv?.getContext?.("2d", {willReadFrequently: true});
  if (!c) return null;
  const size = Math.round(cap / (cjk ? 0.86 : font.cap));
  c.font = (cjk ? '900 {s}px "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif' : font.css + ', "PingFang SC", "Noto Sans CJK SC", sans-serif').replace("{s}", size);
  c.textAlign = "center"; c.textBaseline = "alphabetic";
  c.translate(S / 2, S / 2); c.rotate(turn);
  c.fillText(ch, 0, cjk ? cap * 0.62 : cap / 2);
  const data = c.getImageData(0, 0, S, S).data, m = new Uint8Array(S * S);
  let x0 = S, y0 = S, x1 = -1, y1 = -1;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (data[(y * S + x) * 4 + 3] >= 120) {
    m[y * S + x] = 1; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return x1 < 0 ? null : {m, S, x0, y0, x1, y1};
}
function dilate(m, w, h, r = 1) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x])
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) out[Y * w + X] = 1; }
  return out;
}
// A tile rectangle turned by `turn` around (cx, cy).
function tileMask(w, h, cx, cy, tw, th, turn) {
  const m = new Uint8Array(w * h), co = Math.cos(-turn), si = Math.sin(-turn);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy, u = dx * co - dy * si, v = dx * si + dy * co;
    if (Math.abs(u) <= tw / 2 && Math.abs(v) <= th / 2) m[y * w + x] = 1;
  }
  return m;
}

// Styles of one letter: [tile fill or null, letter colour, letter outline].
export const STYLE = {
  red: [C.R, C.W], black: [C.K, C.W], white: [C.W, C.K], redOnBlack: [C.K, C.R], redOnWhite: [C.W, C.R],
  bare: [null, C.W], bareRed: [null, C.R], bareBlack: [null, C.K],
};
// `text` as a collage. `styles` is a list of style names picked from in turn (or a
// function of the index); `mix` swaps letters to lower case now and then; `size`
// jitters the cap height; `outer` adds a white ring outside the black outline (for
// bare letters on dark ground).
export function collage(text, {cap = 14, seed = 1, styles = ["red", "black", "white", "black", "white"], mix = 0.25, turn = 0.14,
  jitter = 0.14, fonts = FONTS, outer = true, gap = 0, pad = null, square = false, border = 1} = {}) {
  const pieces = [];
  let i = 0;
  for (const raw of text) {
    if (raw === " ") { pieces.push({space: Math.round(cap * 0.5)}); i++; continue; }
    const style = STYLE[typeof styles === "function" ? styles(i) : styles[i % styles.length]] || STYLE.white;
    const font = fonts[Math.floor(hash(i, seed) * fonts.length)];
    const lower = !font.upper && /[A-Z]/.test(raw) && hash(i, seed + 5) < mix;
    const ch = lower ? raw.toLowerCase() : raw;
    const size = Math.max(5, Math.round(cap * (1 + (hash(i, seed + 2) - 0.5) * 2 * jitter) * (lower ? 1.12 : 1)));
    const t = (hash(i, seed + 3) - 0.5) * 2 * turn;
    const glyph = glyphMask(ch, size, font, style[0] ? t * 0.4 : t);
    if (!glyph) { i++; continue; }
    const {m, S, x0, y0, x1, y1} = glyph;
    const p = pad ?? Math.max(2, Math.round(size * (square ? 0.13 : 0.2)));
    const gw = x1 - x0 + 1, gh = y1 - y0 + 1;
    const th = Math.max(gh, size) + p * 2, tw = Math.max(gw + p * 2, square ? Math.round(th * 0.86) : 0);
    // the piece's own box: room for the tile (turned), its border and outline
    const room = style[0] ? border + 2 + Math.ceil(Math.abs(t) * th * 0.5) : 3;
    const w = (style[0] ? tw : gw) + room * 2, h = (style[0] ? th : gh) + room * 2, g = grid(w, h);
    const ox = Math.round((w - gw) / 2), oy = Math.round((h - gh) / 2);
    const letter = new Uint8Array(w * h);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (m[y * S + x]) letter[(y - y0 + oy) * w + x - x0 + ox] = 1;
    let body;
    if (style[0]) {
      body = tileMask(w, h, w / 2, h / 2, tw, th, t);
      const edge = dilate(body, w, h, border), out = dilate(edge, w, h, 1);
      for (let k = 0; k < w * h; k++) g.px[k] = out[k] ? C.K : null;
      for (let k = 0; k < w * h; k++) if (edge[k]) g.px[k] = C.W;
      for (let k = 0; k < w * h; k++) if (body[k]) g.px[k] = style[0];
      for (let k = 0; k < w * h; k++) if (letter[k]) g.px[k] = style[1];
    } else {
      const ring = dilate(letter, w, h, 1), ring2 = outer ? dilate(ring, w, h, 1) : ring;
      for (let k = 0; k < w * h; k++) g.px[k] = ring2[k] && !ring[k] ? C.W : ring[k] ? C.K : null;
      for (let k = 0; k < w * h; k++) if (letter[k]) g.px[k] = style[1];
      body = ring2;
    }
    // the baseline: letters sit on one line, tiles bob a pixel or two
    const drop = Math.round((hash(i, seed + 7) - 0.5) * 4);
    pieces.push({g, base: (S / 2 + (CJK.test(ch) ? size * 0.5 : size / 2)) - y0 + oy + drop});
    i++;
  }
  const items = pieces.filter(p => p.g);
  if (!items.length) return grid(1, 1);
  const overlap = 2 - gap;
  const width = pieces.reduce((n, p) => n + (p.space ?? p.g.w - overlap), overlap);
  const above = Math.ceil(Math.max(...items.map(p => p.base))), below = Math.ceil(Math.max(...items.map(p => p.g.h - p.base)));
  const out = grid(Math.max(1, width), above + below);
  let x = 0;
  pieces.forEach((p, n) => {
    if (p.space) { x += p.space; return; }
    const top = Math.round(above - p.base);
    // later pieces overlap earlier ones, as cut-outs pasted left to right
    for (let y = 0; y < p.g.h; y++) for (let k = 0; k < p.g.w; k++) {
      const v = p.g.px[y * p.g.w + k];
      if (v) set(out, x + k, top + y, v);
    }
    x += p.g.w - overlap;
  });
  return out;
}

// A handwritten line in red with a white outline (and a black one outside that).
export function scribble(text, {size = 16, color = C.R, turn = -0.1} = {}) {
  const S = Math.ceil(size * (text.length * 0.9 + 4)), H = Math.ceil(size * 3), cv = make(S, H), c = cv?.getContext?.("2d", {willReadFrequently: true});
  if (!c) return null;
  c.font = `400 ${Math.round(size * 1.35)}px "Kaushan Script", cursive`;
  c.textBaseline = "middle"; c.translate(size, H / 2); c.rotate(turn); c.fillText(text, 0, 0);
  const data = c.getImageData(0, 0, S, H).data, m = new Uint8Array(S * H);
  for (let k = 0; k < S * H; k++) m[k] = data[k * 4 + 3] >= 110 ? 1 : 0;
  const r1 = dilate(m, S, H, 1), r2 = dilate(r1, S, H, 1), r3 = dilate(r2, S, H, 1);
  const g = grid(S, H);
  for (let k = 0; k < S * H; k++) g.px[k] = m[k] ? color : r2[k] ? C.W : r3[k] ? C.K : null;
  return crop(g);
}
export function crop(g) {
  let x0 = g.w, y0 = g.h, x1 = -1, y1 = -1;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.px[y * g.w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return grid(1, 1);
  const out = grid(x1 - x0 + 1, y1 - y0 + 1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.px[(y - y0) * out.w + x - x0] = g.px[y * g.w + x];
  return out;
}

// A red brush-stroke X: two rough bands, the second laid over the first.
export function brushX(size = 40, {color = C.R} = {}) {
  const g = grid(size, size);
  const stroke = (ax, ay, bx, by, wid, seed) => {
    const len = Math.hypot(bx - ax, by - ay), n = Math.ceil(len * 2), nx = -(by - ay) / len, ny = (bx - ax) / len;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
      // the brush is widest a third of the way in, thins and frays toward its ends
      const w = wid * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, t * 1.1))) * (1 + (hash(Math.floor(i / 3), seed) - 0.5) * 0.3);
      for (let k = -w / 2; k <= w / 2; k += 0.5) {
        const edge = Math.abs(k) > w / 2 - 1.2, end = t < 0.1 || t > 0.88;
        if ((edge || end) && hash(Math.floor(i / 2) * 13 + Math.round(k * 2), seed) < (end ? 0.45 : 0.2)) continue;
        set(g, x + nx * k, y + ny * k, color);
      }
    }
  };
  stroke(size * 0.12, size * 0.1, size * 0.9, size * 0.92, size * 0.27, 1);
  stroke(size * 0.88, size * 0.06, size * 0.14, size * 0.94, size * 0.23, 2);
  return g;
}

// A slanted plate: fill, a white border, a black outline. `lean` slants the sides;
// `jag` cuts the top and bottom edges into small steps, as if torn.
export function plate(w, h, {fill = C.K, border = C.W, bw = 2, outline = C.K, lean = 4, tilt = 0, jag = 0, seed = 1} = {}) {
  const g = grid(w, h);
  const inside = (x, y, d) => {
    const top = tilt * (1 - x / w) + d + (jag ? Math.floor(hash(Math.floor(x / 5), seed) * jag) : 0);
    const bot = h - 1 - d - (jag ? Math.floor(hash(Math.floor(x / 6), seed + 1) * jag) : 0);
    if (y < top || y > bot) return false;
    const sl = lean * (1 - (y - top) / Math.max(1, bot - top));
    return x >= sl + d && x <= w - 1 - (lean - sl) - d;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (inside(x, y, 1 + bw)) g.px[y * w + x] = fill;
    else if (inside(x, y, 1)) g.px[y * w + x] = border;
    else if (inside(x, y, 0) && outline) g.px[y * w + x] = outline;
  }
  return g;
}

// A white zigzag bolt, like a speech-balloon tail (points left).
export function bolt(w = 30, h = 16) {
  const pts = [[0, h * 0.5], [w * 0.45, h * 0.05], [w * 0.4, h * 0.35], [w, h * 0.15], [w * 0.62, h * 0.6], [w * 0.68, h * 0.4], [w * 0.1, h * 0.95]];
  const g = grid(w, h), m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let hit = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y + .5) !== (yj > y + .5) && x + .5 < (xj - xi) * (y + .5 - yi) / (yj - yi) + xi) hit = !hit;
    }
    m[y * w + x] = hit ? 1 : 0;
  }
  const o = dilate(m, w, h, 1);
  for (let k = 0; k < w * h; k++) g.px[k] = m[k] ? C.W : o[k] ? C.K : null;
  return g;
}

// ---- the city ---------------------------------------------------------------------
// The title screen's backdrop, `W` by `H` sprite pixels: a grey band of rings at
// the top behind a torn white edge, a black sky with dark red stars, black towers
// with red windows and white edges, red shards fanning out behind where the title
// sits, and red trees and rooftops below. Returns the raster and the star spots
// (which twinkle).
export function city(W, H, seed = 1) {
  const g = grid(W, H), px = g.px;
  for (let k = 0; k < W * H; k++) px[k] = C.R;
  const rnd = (() => { let n = seed * 997; return () => hash(n++, seed); })();
  // the grey band and its torn edge
  const band = x => Math.round(H * 0.06 + x * 0.05 + (Math.floor(x / 9) % 2 ? 2 : 0) + hash(Math.floor(x / 4), seed) * 3);
  // the sky's lower edge: a white ridge zigzagging across
  const ridge = [];
  for (let x = -20, y = H * 0.42; x < W + 30;) { ridge.push([x, y]); x += 10 + rnd() * 24; y = H * (0.3 + rnd() * 0.16); }
  const ridgeAt = x => { for (let i = 1; i < ridge.length; i++) if (ridge[i][0] >= x) { const [ax, ay] = ridge[i - 1], [bx, by] = ridge[i]; return ay + (by - ay) * (x - ax) / (bx - ax); } return H * 0.4; };
  const cx = -W * 0.25, cy = -H * 1.5;
  for (let x = 0; x < W; x++) {
    const b = band(x), r = Math.round(ridgeAt(x));
    for (let y = 0; y < Math.min(H, r + 4); y++) {
      let v;
      if (y < b) v = Math.floor(Math.hypot(x - cx, y - cy) / 7) % 2 ? C.g : C.G;
      else if (y < b + 3) v = C.W;
      else if (y < b + 4) v = C.K;
      else if (y < r) v = C.K;
      else v = C.W;
      px[y * W + x] = v;
    }
  }
  // stars in the sky
  const stars = [];
  for (let n = 0; n < W * H / 900; n++) {
    const x = Math.floor(rnd() * W), y = Math.floor(band(x) + 6 + rnd() * (H * 0.35));
    if (y < ridgeAt(x) - 3) { stars.push([x, y]); for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) set(g, x + dx, y + dy, dx || dy ? C.d : C.r); }
  }
  // towers: a dark red row behind, a black row in front
  const towers = (top0, top1, fill, win, edge, minW, maxW, layer) => {
    for (let x = -6; x < W;) {
      const w = Math.round(minW + rnd() * (maxW - minW)), top = Math.round(H * (top0 + rnd() * (top1 - top0)));
      const pick = rnd(), kind = pick < 0.4 ? 9 : pick < 0.62 ? 0 : pick < 0.8 ? 1 : pick < 0.92 ? 2 : 3;
      const slope = layer && rnd() < 0.5 ? (rnd() - 0.5) * 0.5 : 0;
      for (let y = top - 8; y < H; y++) for (let k = 0; k < w; k++) {
        const roof = top + Math.round(slope * (k - w / 2));
        if (y < roof) continue;
        const X = x + k, inner = k > 2 && k < w - 2 && y > roof + 2 && y < top + (H - top) * 0.7;
        let v = fill;
        if (inner) {
          const u = k - 2, t = y - top - 3;
          if (kind === 0 && u % 4 < 2 && t % 4 < 2) v = win;                 // window grid
          else if (kind === 1 && (u + t) % 6 < 2) v = win;                    // diagonal stripes
          else if (kind === 2 && t % 5 < 2 && u % 7 < 5) v = win;             // long windows
          else if (kind === 3 && (u * 3 + t) % 11 === 0) v = win;            // sparse lights
        }
        if (edge && (k < 2 || y === roof)) v = edge;
        set(g, X, y, v);
      }
      // a water tank or an aerial on some roofs
      if (rnd() < 0.35) { const ax = x + Math.floor(w / 2); for (let y = top - 6; y < top; y++) set(g, ax, y, fill); set(g, ax - 1, top - 6, edge || fill); set(g, ax + 1, top - 6, edge || fill); }
      else if (rnd() < 0.3) for (let y = top - 4; y < top; y++) for (let k = 2; k < 7; k++) set(g, x + k, y, fill);
      x += w + (layer ? -1 : 1) + Math.floor(rnd() * 3);
    }
  };
  towers(0.3, 0.46, C.r, C.d, null, 10, 26, 0);
  towers(0.36, 0.66, C.K, C.R, C.W, 12, 30, 1);
  // shards fanning from behind the title's left side
  const ox = W * 0.22, oy = H * 0.5;
  const shard = (a0, a1, len, color) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const a = Math.atan2(y - oy, x - ox), d = Math.hypot(x - ox, y - oy);
      if (a >= a0 && a <= a1 && d < len && d > 8) px[y * W + x] = color;
    }
  };
  shard(-0.28, -0.12, W * 0.85, C.K);
  shard(0.08, 0.2, W * 0.8, C.R);
  shard(0.22, 0.27, W * 0.7, C.W);
  shard(2.7, 3.05, W * 0.3, C.K);
  // red rooftops below, then clumps of trees
  for (let x = -4; x < W;) {
    const w = 6 + Math.floor(rnd() * 18), top = Math.round(H * (0.78 + rnd() * 0.1));
    for (let y = top; y < H; y++) for (let k = 0; k < w; k++) {
      const win = k > 1 && k < w - 2 && y > top + 2 && (k % 4 < 2) && ((y - top) % 5 < 2) && hash(x + k, y) < 0.5;
      set(g, x + k, y, k === 0 ? C.r : win ? C.K : C.H);
    }
    x += w + Math.floor(rnd() * 2);
  }
  for (let n = 0; n < W / 14; n++) {
    const tx = rnd() * W, ty = H * (0.88 + rnd() * 0.1);
    // a clump of lobes: dark red, lit red on top, black outline
    const lobes = Array.from({length: 4 + Math.floor(rnd() * 4)}, () => [(rnd() - 0.5) * 16, (rnd() - 0.6) * 7, 3 + rnd() * 4]);
    const inClump = (x, y, grow = 0) => lobes.some(([lx, ly, r]) => Math.hypot(x - lx, (y - ly) * 1.2) <= r + grow);
    for (let y = -16; y <= 10; y++) for (let x = -16; x <= 16; x++) {
      if (inClump(x, y)) set(g, tx + x, ty + y, inClump(x, y + 2) ? C.d : C.r);
      else if (inClump(x, y, 1)) set(g, tx + x, ty + y, C.K);
    }
  }
  // halftone: red dots on black in the lower left, black dots on red at the right
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = (W * 0.2 - x) / (W * 0.2) + (y - H * 0.7) / (H * 0.3);
    if (a > 1.2) px[y * W + x] = x % 4 < Math.min(3, (a - 1) * 2.4) && y % 4 < Math.min(3, (a - 1) * 2.4) ? C.R : C.K;
    const b = (x - W * 0.82) / (W * 0.18) - Math.abs(y - H * 0.55) / (H * 0.5);
    if (b > 0.2 && px[y * W + x] === C.R && x % 4 < b * 3 && y % 4 < b * 3) px[y * W + x] = C.K;
  }
  return {g, stars};
}

// Fast output of a large raster through ImageData.
const rgb = new Map();
export function paintGrid(c, g) {
  const img = c.createImageData(g.w, g.h), d = img.data;
  for (let k = 0; k < g.px.length; k++) {
    const v = g.px[k];
    if (!v) continue;
    let p = rgb.get(v);
    if (!p) { p = [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16)); rgb.set(v, p); }
    d[k * 4] = p[0]; d[k * 4 + 1] = p[1]; d[k * 4 + 2] = p[2]; d[k * 4 + 3] = 255;
  }
  c.putImageData(img, 0, 0);
}

// A screen of shards for menus: black, with big red wedges cutting across from the
// lower left, a thin white one and a dark red one, and halftone dots in a corner.
export function shards(W, H, seed = 1, {ground = C.K} = {}) {
  const g = grid(W, H), px = g.px;
  for (let k = 0; k < W * H; k++) px[k] = ground;
  const poly = (pts, color) => {
    const P = pts.map(([x, y]) => [x * W, y * H]);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let hit = false;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const [xi, yi] = P[i], [xj, yj] = P[j];
        if ((yi > y + .5) !== (yj > y + .5) && x + .5 < (xj - xi) * (y + .5 - yi) / (yj - yi) + xi) hit = !hit;
      }
      if (hit) px[y * W + x] = color;
    }
  };
  const j = n => (hash(n, seed) - 0.5) * 0.08;
  poly([[-0.1, 0.95 + j(1)], [0.62 + j(2), 0.18], [0.7 + j(3), 0.3], [0.05, 1.1]], C.r);
  poly([[-0.1, 0.78 + j(4)], [0.55 + j(5), 0.28], [0.6, 0.36], [-0.1, 0.92]], C.R);
  poly([[0.2, 1.1], [1.1, 0.42 + j(6)], [1.1, 0.62], [0.42, 1.1]], C.R);
  poly([[0.34, 1.1], [1.1, 0.66 + j(7)], [1.1, 0.7], [0.4, 1.1]], C.W);
  poly([[0.52, 0], [0.78, 0], [0.4, 0.42]], C.d);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = (x - W * 0.78) / (W * 0.22) + (H * 0.3 - y) / (H * 0.3);
    if (a > 0.6 && px[y * W + x] === ground && x % 4 < Math.min(3, a * 1.5) && y % 4 < Math.min(3, a * 1.5)) px[y * W + x] = C.d;
  }
  return g;
}
// The character screen: a white band and a black one cut diagonally across a dark red
// wall of bricks, like a page torn from a sketchbook.
export function split(W, H, seed = 1) {
  const g = grid(W, H), px = g.px;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const row = Math.floor(y / 6), bx = (x + (row % 2) * 7) % 14;
    px[y * W + x] = y % 6 === 0 || bx === 0 ? C.D : (hash(Math.floor((x + (row % 2) * 7) / 14), row + seed) < 0.3 ? C.d : C.r);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W - (1 - y / H) * 0.25;
    if (u < 0.36) px[y * W + x] = C.W;
    if (u < 0.33 && u > 0.05) px[y * W + x] = u < 0.08 ? C.G : C.K;
    if (u >= 0.36 && u < 0.375) px[y * W + x] = C.K;
  }
  return g;
}

// A patch of black and white stars of every size, packed like camouflage, with a
// torn white edge along the side facing into the screen. `corner` is which corner
// it fills: "tl", "tr", "bl" or "br".
export function starPatch(w, h, seed = 1, corner = "tl") {
  const g = grid(w, h), px = g.px;
  const flipX = corner[1] === "r", flipY = corner[0] === "b";
  const inside = (x, y) => {
    const u = flipX ? w - 1 - x : x, v = flipY ? h - 1 - y : y;
    // the patch ends in a torn diagonal edge
    const edge = (1 - u / w) * h * 0.95 - v + Math.floor(hash(Math.floor(u / 4), seed) * 5);
    return edge;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const e = inside(x, y);
    if (e > 3) px[y * w + x] = C.K;
    else if (e > 0) px[y * w + x] = C.W;
  }
  // stars: big and small, white and grey, each turned its own way
  const star = (cx, cy, r, turn, color) => {
    const pts = [];
    for (let i = 0; i < 10; i++) { const a = turn + i * Math.PI / 5, rr = i % 2 ? r * 0.42 : r; pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); }
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= w || y >= h || px[y * w + x] !== C.K && px[y * w + x] !== C.s && px[y * w + x] !== C.G) continue;
      let hit = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > y + .5) !== (yj > y + .5) && x + .5 < (xj - xi) * (y + .5 - yi) / (yj - yi) + xi) hit = !hit;
      }
      if (hit) px[y * w + x] = color;
    }
  };
  let n = 0;
  for (let k = 0; k < w * h / 60; k++) {
    const x = hash(k, seed) * w, y = hash(k, seed + 1) * h;
    if (inside(Math.floor(x), Math.floor(y)) < 6) continue;
    const r = 3 + hash(k, seed + 2) * hash(k, seed + 3) * 16;
    star(x, y, r, hash(k, seed + 4) * 6.3, n++ % 3 === 0 ? C.W : n % 3 === 1 ? C.s : C.G);
  }
  return g;
}
// Black towers drawn only in black and white: thick white outlines, white windows.
export function towersBW(w, h, seed = 1) {
  const g = grid(w, h), px = g.px;
  let x = 0;
  const rnd = (() => { let n = seed * 31; return () => hash(n++, seed); })();
  const blocks = [];
  while (x < w) { const bw = 14 + Math.floor(rnd() * 22), top = Math.floor(h * (0.05 + rnd() * 0.5)); blocks.push([x, bw, top, rnd()]); x += bw - 2; }
  const body = new Uint8Array(w * h);
  for (const [bx, bw, top] of blocks) for (let y = top; y < h; y++) for (let k = 0; k < bw; k++) if (bx + k < w) body[y * w + bx + k] = 1;
  const ring = dilate(body, w, h, 2), out = dilate(ring, w, h, 1);
  for (let k = 0; k < w * h; k++) px[k] = body[k] ? C.K : ring[k] ? C.W : out[k] ? C.K : null;
  for (const [bx, bw, top, kind] of blocks) for (let y = top + 4; y < h - 2; y++) for (let k = 3; k < bw - 3; k++) {
    const u = k - 3, t = y - top - 4;
    if (kind < 0.5 ? u % 5 < 2 && t % 5 < 2 : (u + t) % 7 < 2 && t < (h - top) * 0.5) if (bx + k < w) px[y * w + bx + k] = C.W;
  }
  // a white edge down the left of each block, as if lit from one side
  for (const [bx, , top] of blocks) for (let y = top; y < h; y++) if (bx >= 0 && bx < w) px[y * w + bx] = C.W;
  return g;
}

// A title word as on a collage poster: each letter on its own tile, as wide as its
// letter, all the same height but each set a pixel or two up or down, sitting on one
// white backing that steps along with the tiles (the white between tiles is that
// backing). The first tile is larger and red, with a thin black line inside its white
// border; the last letter is red on black. The font is a round geometric bold.
export const TITLE_FONT = {css: '800 {s}px Montserrat', cap: 0.7};
export function tileWord(text, {cap = 34, seed = 1, font = TITLE_FONT, firstRed = true, lastRed = true} = {}) {
  const chars = [...text], n = chars.length;
  const bw = Math.max(2, Math.round(cap * 0.16)), padY = Math.round(cap * 0.16);
  const tiles = chars.map((ch, i) => {
    // a space is a stretch of the white backing with no tile on it
    if (ch === " ") return {space: true, w: Math.max(1, Math.round(cap * 0.3) - bw), h: 0, dy: 0};
    const first = i === 0 && firstRed, size = Math.round(cap * (first ? 1.14 : 1));
    const glyph = glyphMask(ch, size, font, 0);
    const gw = glyph ? glyph.x1 - glyph.x0 + 1 : Math.round(size * 0.3);
    const padX = Math.round(cap * (ch === "I" || ch === "!" || ch === "'" ? 0.2 : 0.14));
    const tiny = ch === "'";
    const w = Math.max(Math.round(cap * (tiny ? 0.26 : 0.38)), gw + padX * 2), h = tiny ? Math.round(size * 0.55) + padY : size + padY * 2 + (first ? Math.round(cap * 0.12) : 0);
    const dy = first ? -Math.round(cap * 0.04) : Math.round((hash(i, seed) - 0.5) * cap * 0.1);
    return {ch, glyph, w, h, dy, first, last: i === n - 1 && lastRed};
  });
  const top = Math.max(...tiles.map(t => -t.dy)), margin = bw + 2;
  const solid = tiles.filter(t => !t.space);
  const W = tiles.reduce((s, t) => s + t.w, 0) + bw * (n - 1) + margin * 2;
  const H = Math.max(...solid.map(t => t.h + t.dy + top)) + margin * 2;
  const g = grid(W, H), white = new Uint8Array(W * H);
  let x = margin;
  for (const t of tiles) {
    t.x = x; t.y = margin + top + t.dy;
    if (t.space) {
      // keep the backing joined across the gap, at the height of the tiles around it
      const near = solid[0], y0 = margin + top - Math.round(cap * 0.02), y1 = y0 + (near ? near.h : cap) - Math.round(cap * 0.1);
      for (let y = y0 - bw; y < y1 + bw; y++) for (let k = x - bw; k < x + t.w + bw; k++) if (k >= 0 && y >= 0 && k < W && y < H) white[y * W + k] = 1;
      x += t.w + bw; continue;
    }
    for (let y = t.y - bw; y < t.y + t.h + bw; y++) for (let k = t.x - bw; k < t.x + t.w + bw; k++) if (k >= 0 && y >= 0 && k < W && y < H) white[y * W + k] = 1;
    x += t.w + bw;
  }
  const ring = dilate(white, W, H, 1);
  for (let k = 0; k < W * H; k++) g.px[k] = white[k] ? C.W : ring[k] ? C.K : null;
  for (const t of solid) {
    for (let y = 0; y < t.h; y++) for (let k = 0; k < t.w; k++) set(g, t.x + k, t.y + y, C.K);
    if (t.first) { const inset = Math.max(1, Math.round(cap * 0.05)); for (let y = inset; y < t.h - inset; y++) for (let k = inset; k < t.w - inset; k++) set(g, t.x + k, t.y + y, C.R); }
    if (!t.glyph) continue;
    const {m, S, x0, y0, x1, y1} = t.glyph, gw = x1 - x0 + 1, gh = y1 - y0 + 1;
    const ox = t.x + Math.round((t.w - gw) / 2), oy = t.y + Math.round((t.h - gh) / 2);
    const color = t.last ? C.R : C.W;
    for (let y = y0; y <= y1; y++) for (let k = x0; k <= x1; k++) if (m[y * S + k]) set(g, ox + k - x0, oy + y - y0, color);
  }
  return g;
}
// The small word's banner: black, a white border, the right end cut on a slant, and
// white jagged spikes bursting from the left end.
export function wordBanner(w, h, {seed = 1, rise = 0} = {}) {
  const spike = Math.round(h * 1.1), W = w + spike, g = grid(W, h + 8 + rise), px = g.px, H = h + 8 + rise;
  const body = new Uint8Array(W * H), burst = new Uint8Array(W * H);
  const inBody = (x, y) => { const u = x - spike, v = y - 4 - rise + Math.round(rise * u / w); return v >= 0 && v < h && u >= 0 && u < w - (v / h) * h * 0.5; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inBody(x, y)) body[y * W + x] = 1;
  // three jagged white spikes fanning out to the left
  const o = rise, spikes = [[[spike + 4, 6 + o], [2, 2 + o + h * 0.15], [spike * 0.55, 6 + o + h * 0.32], [spike * 0.15, 4 + o + h * 0.6], [spike + 4, 4 + o + h * 0.62]],
    [[spike + 4, 4 + o + h * 0.55], [spike * 0.35, 4 + o + h * 0.85], [spike * 0.62, 4 + o + h * 0.75], [spike * 0.3, H - 1], [spike + 6, 4 + o + h * 0.92]]];
  for (const pts of spikes) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let hit = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y + .5) !== (yj > y + .5) && x + .5 < (xj - xi) * (y + .5 - yi) / (yj - yi) + xi) hit = !hit;
    }
    if (hit) burst[y * W + x] = 1;
  }
  const edge = dilate(body, W, H, 2), all = dilate(edge.map((v, k) => v | burst[k]), W, H, 1);
  for (let k = 0; k < W * H; k++) px[k] = body[k] ? C.K : edge[k] || burst[k] ? C.W : all[k] ? C.K : null;
  return {g, left: spike};
}

// Lettering pasted from cut-outs, as on a poster's heading: every letter on its own
// black tile, the tiles irregular four- or five-sided scraps, each with a white border
// and a black outline, slightly turned, of varied sizes, overlapping their neighbours.
// The letters are white slab-serif capitals, a few larger, now and then one in lower
// case. Words listed in `red` go small and red, all on one tile of their own.
export const SLAB_FONT = {css: '700 {s}px "Zilla Slab"', cap: 0.66};
export function cutWord(text, {cap = 14, seed = 1, red = [], font = SLAB_FONT, lower = 0.1} = {}) {
  const words = text.split(" ").filter(Boolean);
  const bw = Math.max(1, Math.round(cap * 0.09));
  const pieces = [];
  let n = 0;
  const scrap = (w, h, k, five) => {
    // corners pushed in or out a little; some scraps get a peaked or clipped top
    const j = (a) => Math.round((hash(k, seed + a) - 0.5) * cap * 0.22);
    const pts = [[j(1), j(2)], [w + j(3), j(4)], [w + j(5), h + j(6)], [j(7), h + j(8)]];
    if (five) pts.splice(1, 0, [Math.round(w * (0.3 + hash(k, seed + 9) * 0.4)), -Math.round(cap * (0.12 + hash(k, seed + 10) * 0.12))]);
    return pts;
  };
  const piece = (glyphs, color, k) => {
    // glyphs: [{mask, w, h, dy}] laid side by side in one tile
    const padX = Math.round(cap * 0.16), padY = Math.round(cap * 0.16);
    const inner = glyphs.reduce((s, g) => s + g.w, 0) + Math.round(cap * 0.06) * (glyphs.length - 1);
    const tallest = Math.max(...glyphs.map(g => g.h));
    const tw = inner + padX * 2, th = tallest + padY * 2;
    const five = hash(k, seed + 11) < 0.2;
    const pts = scrap(tw, th, k, five);
    const room = bw + 2 + Math.round(cap * 0.3), W = tw + room * 2, H = th + room * 2, g = grid(W, H);
    const P = pts.map(([x, y]) => [x + room, y + room]);
    const body = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let hit = false;
      for (let i = 0, jj = P.length - 1; i < P.length; jj = i++) {
        const [xi, yi] = P[i], [xj, yj] = P[jj];
        if ((yi > y + .5) !== (yj > y + .5) && x + .5 < (xj - xi) * (y + .5 - yi) / (yj - yi) + xi) hit = !hit;
      }
      body[y * W + x] = hit ? 1 : 0;
    }
    // the black inside is the scrap shrunk by the border; the border is white
    const edge = dilate(body, W, H, 1);
    const core = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let all = body[y * W + x];
      for (let d = 1; all && d <= bw; d++) all = body[y * W + x - d] && body[y * W + x + d] && body[(y - d) * W + x] && body[(y + d) * W + x];
      core[y * W + x] = all ? 1 : 0;
    }
    for (let i = 0; i < W * H; i++) g.px[i] = core[i] ? C.K : body[i] ? C.W : edge[i] ? C.K : null;
    let x = room + padX;
    for (const gl of glyphs) {
      const oy = room + padY + (tallest - gl.h) + gl.dy;
      for (let y = 0; y < gl.h; y++) for (let k2 = 0; k2 < gl.w; k2++) if (gl.mask[y * gl.w + k2]) set(g, x + k2, oy + y, color);
      x += gl.w + Math.round(cap * 0.06);
    }
    return {g, base: room + padY + tallest, room};
  };
  const glyph = (ch, size) => {
    const m = glyphMask(ch, size, font, 0);
    if (!m) return null;
    const w = m.x1 - m.x0 + 1, h = m.y1 - m.y0 + 1, mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = m.m[(m.y0 + y) * m.S + m.x0 + x];
    // letters sit on the baseline: anything hanging below (none in capitals) is ignored
    const base = Math.round(m.S / 2 + size / 2) - m.y0;
    return {mask, w, h, dy: Math.max(0, h - base)};
  };
  words.forEach((word, wi) => {
    if (red.includes(word.toUpperCase())) {
      const gl = [...word].map(ch => glyph(ch, Math.round(cap * 0.62))).filter(Boolean);
      pieces.push({...piece(gl, C.R, n++), gapBefore: wi ? Math.round(cap * 0.2) : 0, lift: Math.round(cap * 0.12)});
      return;
    }
    [...word].forEach((ch, ci) => {
      const k = n++;
      // now and then a vowel in lower case, as the i in a pasted-up word
      const small = /[AEIOU]/.test(ch) && ci > 0 && hash(k, seed + 12) < lower;
      const big = ci === 0 ? 1.12 : 1;
      const size = Math.round(cap * big * (small ? 0.78 : 1) * (1 + (hash(k, seed + 13) - 0.5) * 0.12));
      const gl = glyph(small ? ch.toLowerCase() : ch, size);
      if (!gl) return;
      pieces.push({...piece([gl], C.W, k), gapBefore: ci === 0 && wi ? Math.round(cap * 0.28) : 0, lift: Math.round((hash(k, seed + 14) - 0.5) * cap * 0.12)});
    });
  });
  if (!pieces.length) return grid(1, 1);
  // pasted left to right: each scrap's left edge laid over the last one's right edge,
  // by the width of the border, so only the white borders overlap
  for (const p of pieces) {
    p.l = p.g.w; p.r = -1;
    for (let y = 0; y < p.g.h; y++) for (let k = 0; k < p.g.w; k++) if (p.g.px[y * p.g.w + k]) { p.l = Math.min(p.l, k); p.r = Math.max(p.r, k); }
  }
  const xs = [];
  let edge = 0;
  for (const p of pieces) { const x = edge + p.gapBefore - p.l - (xs.length ? bw + 1 : 0); xs.push(x); edge = x + p.r; }
  const width = edge + 2;
  const above = Math.max(...pieces.map(p => p.base - p.lift)), below = Math.max(...pieces.map(p => p.g.h - p.base + p.lift));
  const out = grid(width, above + below);
  pieces.forEach((p, i) => {
    const top = above - p.base + p.lift;
    for (let y = 0; y < p.g.h; y++) for (let k = 0; k < p.g.w; k++) { const v = p.g.px[y * p.g.w + k]; if (v) set(out, xs[i] + k, top + y, v); }
  });
  return crop(out);
}
