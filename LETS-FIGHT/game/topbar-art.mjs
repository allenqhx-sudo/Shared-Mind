// The top bar, in the creator's design but as pixel art: a black strip with a
// white, slightly jagged lower edge; slanted black banners with white outlines and
// notched arrow tails; a speech-bubble heart (green, black ring, red outline); six
// health cells; life hearts; bombs; the match status; and the MENU button (a red
// square with three white bars, and cut-out letters on a slanted banner).
// Everything is rasterized into sprite pixels; `px` is one sprite pixel on screen.
import {ORIGINAL} from "./hero.mjs";
import {BOMB} from "./bomb-art.mjs";
import {HEART, HEART_SMALL, BANNER, MENU_BASE, MENU_BARS, MENU_LETTERS} from "./ui-sprites.mjs";

export const BAR_H = 28;          // the strip's height in sprite pixels
export const BAR_ROWS = 48;       // what the art may use, including the heart and MENU hanging below
export const HP_CELLS = 6;
export const PAL = {
  K: "#0a080c", W: "#f6f3ee", w: "#ffffff", R: "#e8352a", r: "#9e1d17", G: "#6ee39e", g: "#2f9a62", q: "#c9f7da",
  E: "#3a3742", e: "#57535f", f: "#7d7887", M: ORIGINAL.M,
};
// Health cells are bright red; the hearts are filled magenta; the banner's "!" is white.
const CELL = {top: "#ff9a92", body: "#e8212b", low: "#a3121b"};
const HEART_PAL = {...PAL, G: PAL.M, B: PAL.W};

// ---- a tiny rasterizer: masks on a grid of sprite pixels -------------------------
function grid(w, h) { return {w, h, px: new Array(w * h).fill(null)}; }
function mask(w, h, inside) {
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x + 0.5, y + 0.5)) m[y * w + x] = 1;
  return m;
}
function polygon(points) {
  return (x, y) => {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i], [xj, yj] = points[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
}
function grow(m, w, h, r) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!m[y * w + x]) continue;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r + r) continue;
      const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < w && Y < h) out[Y * w + X] = 1;
    }
  }
  return out;
}
function fill(g, m, color) { for (let i = 0; i < m.length; i++) if (m[i]) g.px[i] = color; }
function stamp(g, rows, pal, x0, y0) {
  rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x] !== "." && pal[r[x]]) {
    const X = x0 + x, Y = y0 + y; if (X >= 0 && Y >= 0 && X < g.w && Y < g.h) g.px[Y * g.w + X] = pal[r[x]];
  } });
}
// A sprite: its pixels as horizontal runs of one colour, for cheap drawing.
function runs(g) {
  const out = [];
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w;) {
    const c = g.px[y * g.w + x], s = x;
    while (x < g.w && g.px[y * g.w + x] === c) x++;
    if (c) out.push(c, s, y, x - s);
  }
  return {w: g.w, h: g.h, runs: out};
}
// Each sprite is painted once into a small image per pixel size, then pasted; where
// there is no canvas to paint into (tests), it is drawn run by run.
const images = new WeakMap();
function spriteImage(sprite, px) {
  let byPx = images.get(sprite);
  if (!byPx) images.set(sprite, byPx = new Map());
  if (!byPx.has(px)) {
    const w = sprite.w * px, h = sprite.h * px;
    const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : globalThis.document?.createElement("canvas");
    const g = canvas?.getContext?.("2d");
    if (g) {
      canvas.width = w; canvas.height = h;
      const r = sprite.runs;
      for (let i = 0; i < r.length; i += 4) { g.fillStyle = r[i]; g.fillRect(r[i + 1] * px, r[i + 2] * px, r[i + 3] * px, px); }
    }
    byPx.set(px, g ? canvas : null);
  }
  return byPx.get(px);
}
export function drawSprite(c, sprite, x, y, px) {
  const image = c.drawImage && spriteImage(sprite, px);
  if (image) { c.drawImage(image, x * px, y * px); return; }
  const r = sprite.runs;
  for (let i = 0; i < r.length; i += 4) { c.fillStyle = r[i]; c.fillRect((x + r[i + 1]) * px, (y + r[i + 2]) * px, r[i + 3] * px, px); }
}

// ---- pixel fonts ---------------------------------------------------------------
const FONT = {
  A: ["010", "101", "111", "101", "101"], B: ["110", "101", "110", "101", "110"], C: ["011", "100", "100", "100", "011"],
  D: ["110", "101", "101", "101", "110"], E: ["111", "100", "110", "100", "111"], F: ["111", "100", "110", "100", "100"],
  G: ["011", "100", "101", "101", "011"], H: ["101", "101", "111", "101", "101"], I: ["111", "010", "010", "010", "111"],
  J: ["001", "001", "001", "101", "010"], K: ["101", "101", "110", "101", "101"], L: ["100", "100", "100", "100", "111"],
  M: ["10001", "11011", "10101", "10001", "10001"], N: ["1001", "1101", "1011", "1001", "1001"], O: ["010", "101", "101", "101", "010"],
  P: ["110", "101", "110", "100", "100"], Q: ["010", "101", "101", "110", "011"], R: ["110", "101", "110", "101", "101"],
  S: ["011", "100", "010", "001", "110"], T: ["111", "010", "010", "010", "010"], U: ["101", "101", "101", "101", "111"],
  V: ["101", "101", "101", "101", "010"], W: ["10001", "10001", "10101", "11011", "10001"], X: ["101", "101", "010", "101", "101"],
  Y: ["101", "101", "010", "010", "010"], Z: ["111", "001", "010", "100", "111"],
  0: ["111", "101", "101", "101", "111"], 1: ["010", "110", "010", "010", "111"], 2: ["111", "001", "111", "100", "111"],
  3: ["111", "001", "011", "001", "111"], 4: ["101", "101", "111", "001", "001"], 5: ["111", "100", "111", "001", "111"],
  6: ["111", "100", "111", "101", "111"], 7: ["111", "001", "001", "010", "010"], 8: ["111", "101", "111", "101", "111"],
  9: ["111", "101", "111", "001", "111"], "/": ["001", "001", "010", "100", "100"], "·": ["0", "0", "1", "0", "0"],
  "×": ["000", "101", "010", "101", "000"], "-": ["000", "000", "111", "000", "000"], " ": ["00"], "!": ["1", "1", "1", "0", "1"], ":": ["0", "1", "0", "1", "0"],
};
export function textWidth(text) { return [...text.toUpperCase()].reduce((n, ch) => n + (FONT[ch] || FONT[" "])[0].length + 1, -1); }
export function glyphRows(ch, on = "w") { return (FONT[ch] || FONT[" "]).map(r => r.replace(/1/g, on).replace(/0/g, ".")); }
export function drawText(c, text, x, y, px, color = PAL.W, shadow = null) {
  let cx = x;
  for (const ch of text.toUpperCase()) {
    const rows = glyphRows(ch);
    if (shadow) rows.forEach((r, j) => [...r].forEach((v, i) => { if (v !== ".") { c.fillStyle = shadow; c.fillRect((cx + i + 1) * px, (y + j + 1) * px, px, px); } }));
    rows.forEach((r, j) => [...r].forEach((v, i) => { if (v !== ".") { c.fillStyle = color; c.fillRect((cx + i) * px, (y + j) * px, px, px); } }));
    cx += rows[0].length + 1;
  }
  return cx - x - 1;
}

// ---- the pieces ---------------------------------------------------------------
// A slanted banner with a notched arrow tail on the left: black inside, white outline.
// `w` and `h` are the body's size; the top edge leans right by `lean`.
function bannerShape(w, h, lean = 3, tail = 6) {
  const t = tail, x0 = t + 1, y0 = 1;
  return [
    [x0 + lean, y0], [x0 + w + lean, y0], [x0 + w, y0 + h], [x0 + 2, y0 + h],
    [x0 + 1, y0 + h - 3], [x0 - t + 1, y0 + h - 2], [x0 + 1, y0 + h - 6], [x0 - t + 3, y0 + h - 7], [x0 + 2, y0 + 2],
  ];
}
export function banner(w, h, {lean = 3, tail = 6, outline = PAL.W, inner = PAL.K} = {}) {
  const W = w + tail + lean + 4, H = h + 3, g = grid(W, H);
  const body = mask(W, H, polygon(bannerShape(w, h, lean, tail)));
  fill(g, grow(body, W, H, 1), outline);
  fill(g, body, inner);
  return runs(g);
}

const cache = new Map();
function piece(key, make) { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); }
// A sprite from rows of palette keys, optionally recoloured.
function sprite(rows, pal = PAL) {
  const g = grid(Math.max(...rows.map(r => r.length)), rows.length);
  stamp(g, rows, pal, 0, 0);
  return runs(g);
}
// The "HP" tag, cut out like the MENU letters: H black on a white tile, P bold and white.
// The "HP" tag, cut out like the MENU letters and stuck on the heart's lower right:
// H black on a white tile tipped left, P a bold white letter tipped right, a little
// higher. Each has a hard shadow.
const TAG_H = [
  "WWWWWWWWWWW",
  "WWWWWWWWWWW",
  "WWKKWWWKKWW",
  "WWKKWWWKKWW",
  "WWKKWWWKKWW",
  "WWKKKKKKKWW",
  "WWKKKKKKKWW",
  "WWKKWWWKKWW",
  "WWKKWWWKKWW",
  "WWKKWWWKKWW",
  "WWWWWWWWWWW",
  "WWWWWWWWWWW",
];
const TAG_P = [
  "WWWWWW.",
  "WWW.WWW",
  "WWW.WWW",
  "WWWWWW.",
  "WWW....",
  "WWW....",
  "WWW....",
  "WWW....",
];
// Adds a 1-pixel black outline around a sprite, so it stays separate over white lines.
function outlined(rows) {
  const h = rows.length + 2, w = Math.max(...rows.map(r => r.length)) + 2;
  const at = (x, y) => (rows[y - 1] || "")[x - 1] || ".";
  const out = [];
  for (let y = 0; y < h; y++) {
    let row = "";
    for (let x = 0; x < w; x++) {
      const v = at(x, y);
      if (v !== ".") { row += v; continue; }
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (at(x + dx, y + dy) !== ".") { near = true; break; }
      row += near ? "K" : ".";
    }
    out.push(row);
  }
  return out;
}
// Turns a small sprite by `deg` degrees (nearest pixel), so a tile sits crooked.
function turn(rows, deg) {
  const a = deg * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
  const h = rows.length, w = Math.max(...rows.map(r => r.length)), cx = (w - 1) / 2, cy = (h - 1) / 2;
  const W = Math.ceil(Math.abs(w * cos) + Math.abs(h * sin)) + 1, H = Math.ceil(Math.abs(w * sin) + Math.abs(h * cos)) + 1;
  const out = [];
  for (let y = 0; y < H; y++) {
    let row = "";
    for (let x = 0; x < W; x++) {
      const dx = x - (W - 1) / 2, dy = y - (H - 1) / 2;
      const sx = Math.round(cx + dx * cos + dy * sin), sy = Math.round(cy - dx * sin + dy * cos);
      row += sy >= 0 && sy < h && sx >= 0 && sx < w ? rows[sy][sx] || "." : ".";
    }
    out.push(row);
  }
  return out;
}

// The health cells fill the banner's own inside: its black body (past the tail) is
// cut into six slanted cells following its shape, with a black border to the white
// outline (4 pixels, 2 at the right end) and a 2-pixel gap between cells. Computed once.
let cellShape = null;
function bannerCells() {
  if (cellShape) return cellShape;
  const h = BANNER.length, w = Math.max(...BANNER.map(r => r.length));
  const at = (x, y) => y >= 0 && y < h && x >= 0 && x < w ? BANNER[y][x] : ".";
  // 4 pixels of black to the white outline (2 at the right end); 2 to the "!" (B).
  const inside = (x, y) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 2; dx++) {
      const v = at(x + dx, y + dy);
      if (v === "W" || v === ".") return false;
      if (v === "B" && Math.abs(dx) <= 2 && Math.abs(dy) <= 2) return false;
    }
    return at(x, y) === "K";
  };
  const pts = [];
  for (let y = 0; y < h; y++) for (let x = 32; x < w; x++) if (inside(x, y)) pts.push([x, y]);
  const lean = 0.32, u = ([x, y]) => x + (y - h / 2) * lean;   // dividers follow the right end's slant
  const lo = Math.min(...pts.map(u)), hi = Math.max(...pts.map(u)) + 1, step = (hi - lo) / HP_CELLS;
  const top = new Map(), bottom = new Map();
  for (const [x, y] of pts) { top.set(x, Math.min(top.get(x) ?? y, y)); bottom.set(x, Math.max(bottom.get(x) ?? y, y)); }
  const cells = Array.from({length: HP_CELLS}, () => ({runs: [], left: Infinity}));
  for (const p of pts) {
    const t = (u(p) - lo) / step, i = Math.min(HP_CELLS - 1, Math.floor(t)), f = t - i;
    if (f * step < 1 || f * step > step - 1) continue;   // the 2-pixel gap between cells
    const [x, y] = p, shade = y - top.get(x) < 2 ? "top" : bottom.get(x) - y < 3 ? "low" : "body";
    cells[i].runs.push(x, y, shade);
    cells[i].left = Math.min(cells[i].left, x);
    if (shade === "body" && y - top.get(x) === 2 && (cells[i].mark === undefined || x < cells[i].mark[0])) cells[i].mark = [x, y];
  }
  // Merge each cell's pixels into horizontal runs of one shade (x, y, length, shade).
  for (const cell of cells) {
    const px = [];
    for (let k = 0; k < cell.runs.length; k += 3) px.push([cell.runs[k + 1], cell.runs[k], cell.runs[k + 2]]);
    px.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const merged = [];
    for (const [y, x, shade] of px) {
      const last = merged.length - 4;
      if (last >= 0 && merged[last + 1] === y && merged[last] + merged[last + 2] === x && merged[last + 3] === shade) merged[last + 2]++;
      else merged.push(x, y, 1, shade);
    }
    cell.spans = merged;
  }
  cellShape = {cells, lean, h};
  return cellShape;
}
function cells(c, x, y, hp, px, {lost = 0, blink = false, glint = -1} = {}) {
  const {cells: list, lean, h} = bannerCells();
  list.forEach((cell, i) => {
    const full = i < hp, flashing = blink && !full && i < hp + lost;
    const col = flashing ? {top: PAL.w, body: PAL.w, low: "#ffd0cc"} : full ? CELL : {top: PAL.f, body: PAL.e, low: PAL.E};
    const r = cell.runs, sp = cell.spans;
    for (let k = 0; k < sp.length; k += 4) { c.fillStyle = col[sp[k + 3]]; c.fillRect((x + sp[k]) * px, (y + sp[k + 1]) * px, sp[k + 2] * px, px); }
    if (full && !flashing && cell.mark) { c.fillStyle = PAL.w; c.fillRect((x + cell.mark[0] + 2) * px, (y + cell.mark[1]) * px, 4 * px, px); c.fillRect((x + cell.mark[0] + 1) * px, (y + cell.mark[1] + 1) * px, 2 * px, px); }
    if (full && !flashing && glint >= 0) {
      c.fillStyle = PAL.w;
      for (let k = 0; k < r.length; k += 3) {
        const gu = r[k] + (r[k + 1] - h / 2) * lean;
        if (Math.abs(gu - glint) < 1 && r[k + 2] === "body") c.fillRect((x + r[k]) * px, (y + r[k + 1]) * px, px, px);
      }
    }
  });
}

export const MENU_W = 100, MENU_H = 43;
const LIVES_X = 204;
// Digits at double size with a hard shadow, for counts that must read at a glance.
function drawBold(c, text, x, y, px) {
  let cx = x;
  for (const ch of text) {
    const rows = glyphRows(ch);
    for (const [col, dx] of [[PAL.K, 1], [PAL.W, 0]]) rows.forEach((r, j) => [...r].forEach((v, i) => {
      if (v !== ".") { c.fillStyle = col; c.fillRect((cx + i * 2 + dx) * px, (y + j * 2 + dx) * px, 2 * px, 2 * px); }
    }));
    cx += rows[0].length * 2 + 2;
  }
}
// Where the clickable parts are, in CSS pixels, for a bar `width` wide.
export function topBarLayout(width, px = 2, {findMe = false} = {}) {
  const cols = Math.floor(width / px), menuX = cols - MENU_W - 2;
  const fw = textWidth("FIND ME") + 16;
  return {
    cols, menu: {x: menuX * px, y: 0, w: MENU_W * px, h: MENU_H * px},
    findMe: findMe ? {x: (menuX - fw - 2) * px, y: 0, w: fw * px, h: BAR_H * px} : null,
  };
}

// The MENU button. Idle: the cut-out letters hop one after another every few
// seconds. Hover: they lift. Click (`pressAge`, seconds): it presses down, the red
// square flashes white and the bars slide out to the right.
export function drawMenu(c, x, y, px, {time = null, hover = false, pressAge = Infinity} = {}) {
  const pressed = pressAge < 0.22, flash = pressAge < 0.1;
  const dy = pressed ? 2 : 0;
  drawSprite(c, piece(flash ? "menuFlash" : "menu", () => sprite(MENU_BASE, flash ? {...PAL, R: PAL.w} : PAL)), x, y + dy, px);
  const slide = pressAge < 0.3 ? Math.round(Math.sin(pressAge / 0.3 * Math.PI) * 4) : 0;
  MENU_BARS.ys.forEach((by, i) => {
    const bx = x + MENU_BARS.x + Math.max(0, slide - i);
    c.fillStyle = PAL.K; c.fillRect((bx - 1) * px, (y + dy + by + 1) * px, MENU_BARS.w * px, MENU_BARS.h * px);
    c.fillStyle = flash ? PAL.R : PAL.W; c.fillRect(bx * px, (y + dy + by) * px, MENU_BARS.w * px, MENU_BARS.h * px);
  });
  MENU_LETTERS.forEach((l, i) => {
    const hop = time !== null && ((time - i * 0.11) % 2.8 + 2.8) % 2.8 < 0.11 ? 1 : 0;
    const lift = hover ? 1 : 0;
    drawSprite(c, piece("letter" + i, () => sprite(l.rows)), x + l.x, y + dy + l.y - hop - lift + (pressed ? -1 : 0), px);
  });
}

// The whole bar. Motion (seconds, optional): `time` (heartbeat, glint, letters),
// `hitAge` (shake, white flash, blinking cells), `lifeAge` (the lost life blinks),
// `menuHover`, `menuPressAge`.
export function drawTopBar(c, width, s = {}, px = 2) {
  const {hp = HP_CELLS, lives = 3, bombs = 5, status = "", lost = 0, out = false, time = null, hitAge = Infinity,
    lifeAge = Infinity, findMe = false, menuHover = false, menuPressAge = Infinity, playing = true} = s;
  const {cols, menu, findMe: find} = topBarLayout(width, px, {findMe});
  // the strip and its jagged white edge
  c.fillStyle = PAL.K; c.fillRect(0, 0, cols * px + px, BAR_H * px);
  c.fillStyle = PAL.W; c.fillRect(0, BAR_H * px, cols * px + px, 2 * px);
  for (let x = 9; x < cols; x += 29 + (x * 7) % 19) {   // little tears in the edge
    c.fillStyle = PAL.W; c.fillRect(x * px, (BAR_H + 2) * px, 4 * px, px); c.fillRect((x + 1) * px, (BAR_H + 3) * px, 2 * px, px);
  }
  if (playing) {
    const knocked = out || hp <= 0, moving = time !== null;
    const jolt = hitAge < 0.35 ? Math.round(Math.sin(hitAge * 70) * 3 * (1 - hitAge / 0.35)) : 0;
    const bob = hitAge < 0.35 ? Math.round(Math.cos(hitAge * 55) * 1.5 * (1 - hitAge / 0.35)) : 0;
    c.save(); c.translate(jolt * px, bob * px);
    // the banner, the HP tag and the cells
    const bx = 38, by = 0;
    drawSprite(c, piece("banner", () => sprite(BANNER, HEART_PAL)), bx, by, px);
    const blink = hitAge < 0.36 && Math.floor(hitAge / 0.09) % 2 === 0;
    const g = moving ? (time % 2.6) / 0.55 : 2;
    cells(c, bx, by, Math.max(0, hp), px, {lost, blink, glint: g < 1 ? 30 + g * Math.max(0, hp) * 17 : -1});
    // the heart: beats (faster when low), flashes white when hit, grey when out
    const period = hp <= 2 ? 0.6 : 1.3, beat = moving && !knocked ? (time % period) / period : 1;
    const lift = beat < 0.08 || (beat > 0.16 && beat < 0.22) ? 1 : 0;
    const look = knocked ? "out" : hitAge < 0.12 ? "hit" : "live";
    const heartPal = look === "out" ? {...PAL, G: PAL.e, R: PAL.f} : look === "hit" ? {...PAL, G: PAL.w} : HEART_PAL;
    drawSprite(c, piece("heart" + look, () => sprite(HEART, heartPal)), 0, 1 - lift, px);
    if (look === "live") { c.fillStyle = PAL.w; c.fillRect(14 * px, (12 - lift) * px, 3 * px, 2 * px); c.fillRect(13 * px, (14 - lift) * px, 2 * px, 2 * px); }
    // the HP tag on the heart's lower right
    const tagH = piece("tagH", () => outlined(turn(TAG_H, -8))), tagP = piece("tagP", () => outlined(turn(TAG_P, 10)));
    drawSprite(c, piece("tagHShadow", () => sprite(tagH, {W: PAL.K, K: PAL.K})), 30, 16, px);
    drawSprite(c, piece("tagH" + knocked, () => sprite(tagH, knocked ? {W: PAL.e, K: PAL.K} : PAL)), 28, 14, px);
    drawSprite(c, piece("tagPShadow", () => sprite(tagP, {W: PAL.K, K: PAL.K})), 41, 19, px);
    drawSprite(c, piece("tagP" + knocked, () => sprite(tagP, {W: knocked ? PAL.R : PAL.W, K: PAL.K})), 40, 17, px);
    c.restore();
    // lives and bombs
    // Lives and bombs share their own banner, set apart from the health.
    const gx = LIVES_X;
    drawSprite(c, piece("livesBanner", () => banner(104, 20, {lean: 3, tail: 6})), gx, 2, px);
    const fresh = lifeAge < 0.9 && Math.floor(lifeAge / 0.15) % 2 === 0;
    for (let i = 0; i < 3; i++) {
      const look = i < lives ? "live" : i === lives && fresh ? "hit" : "out";
      const pal = look === "out" ? {...PAL, G: PAL.E, R: PAL.e, K: PAL.K} : look === "hit" ? {...PAL, G: PAL.w} : HEART_PAL;
      drawSprite(c, piece("life" + look, () => sprite(HEART_SMALL, pal)), gx + 12 + i * 21, 3, px);
    }
    // the bomb at double size, and a bold count
    const bombX = gx + 78;
    BOMB.forEach((r, y) => [...r].forEach((v, x) => { if (v !== ".") { c.fillStyle = ORIGINAL[v]; c.fillRect((bombX + x * 2) * px, (5 + y * 2) * px, 2 * px, 2 * px); } }));
    drawBold(c, String(Math.max(0, Math.min(9, bombs))), bombX + 18, 8, px);
  }
  // the match status, centred in its own small banner
  const right = menu.x / px - (find ? find.w / px + 4 : 0);
  if (status) {
    const tw = textWidth(status), mid = Math.floor(cols / 2);
    const left = playing ? Math.max(LIVES_X + 126, mid - Math.floor(tw / 2) - 8) : mid - Math.floor(tw / 2) - 8;
    if (left + tw + 18 < right) {
      drawSprite(c, piece("status" + tw, () => banner(tw + 6, 9, {lean: 2, tail: 4})), left, 8, px);
      drawText(c, status, left + 8, 11, px);
    }
  }
  if (find) {
    const fx = find.x / px;
    drawSprite(c, piece("find", () => banner(textWidth("FIND ME") + 6, 9, {lean: 2, tail: 4})), fx, 8, px);
    drawText(c, "FIND ME", fx + 8, 11, px);
  }
  drawMenu(c, menu.x / px, 0, px, {time, hover: menuHover, pressAge: menuPressAge});
}
