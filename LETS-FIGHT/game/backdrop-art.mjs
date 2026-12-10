// The backdrop behind the page: an original pixel-art dungeon wall in three themes
// (stone, ice, lava), one picked at random for each room. Bricks with varied tones and cracks, stone pillars,
// barred arched windows, hanging banners, flickering torches with a warm glow, and a
// floor ledge. Everything is drawn on a grid of sprite pixels (`px` screen pixels
// each). The wall is painted once per size and theme; the torch flames and glows
// are drawn every frame on top.

export const THEME_NAMES = ["stone", "ice", "lava"];
// The same theme for everyone in a room: picked from the room's id.
export function pickTheme(seed = "") {
  let h = 2166136261;
  for (const ch of String(seed)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return THEME_NAMES[h % THEME_NAMES.length];
}
export const THEMES = {
  stone: {wall: ["#2a3040", "#262b3a", "#2e3446", "#232836"], mortar: "#161a24", hi: "#3a4256", lo: "#1b1f2b",
    pillar: ["#3c4459", "#475068", "#2d3445"], trim: "#5a6582", banner: "#6e1820", bannerHi: "#8f2630", crest: "#c9a24a",
    floor: ["#1c202b", "#2a3040"], accent: null, glow: "255,170,80"},
  ice: {wall: ["#28344a", "#243046", "#2d3a52", "#212b3f"], mortar: "#141b28", hi: "#3b4a66", lo: "#1a2233",
    pillar: ["#3d4c66", "#4a5b78", "#2f3b52"], trim: "#cfe4f2", banner: "#28456e", bannerHi: "#335a8c", crest: "#d9eef8",
    floor: ["#1a2232", "#3a6fa0"], accent: "snow", glow: "255,180,90"},
  lava: {wall: ["#2a2626", "#252121", "#2f2a2a", "#211d1d"], mortar: "#141111", hi: "#3a3434", lo: "#1a1616",
    pillar: ["#383232", "#433c3c", "#2b2626"], trim: "#5a5050", banner: "#3a1414", bannerHi: "#541c1c", crest: "#ff6a2a",
    floor: ["#1a1414", "#c8321e"], accent: "lava", glow: "255,110,50"},
};

const hash = (a, b = 0, c = 0) => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v); };

// The parts of the wall that do not move, as rectangles in sprite pixels.
function layout(cols, rows) {
  const pillars = [], windows = [], banners = [], torches = [];
  const span = 92;
  for (let x = 30; x < cols - 10; x += span) pillars.push(x);
  for (let i = 0; i + 1 < pillars.length || i === 0; i++) {
    const left = pillars[i] ?? 0, right = pillars[i + 1] ?? cols, mid = Math.round((left + right) / 2);
    const kind = hash(i, 7);
    if (kind < 0.45) windows.push({x: mid - 12, y: 16, w: 24, h: 32});
    else if (kind < 0.8) banners.push({x: mid - 10, y: 22, w: 20, h: 40});
    torches.push({x: i % 2 ? right - 24 : left + 20, y: Math.round(rows * 0.42)});   // one per bay, alternating sides
    if (right >= cols) break;
  }
  return {pillars, windows, banners, torches: torches.filter(t => t.x > 4 && t.x < cols - 6)};
}

const walls = new Map();
// The box a torch can paint: its largest glow, and its flame and sconce.
function torchPatch(t, px) {
  const rad = Math.ceil(46 * px * 1.09) + px, gx = (t.x + 2) * px, gy = (t.y - 4) * px;
  return [gx - rad, gy - rad, rad * 2, rad * 2 + 12 * px];
}
function wallCanvas(cols, rows, themeName, px) {
  const key = cols + "x" + rows + themeName + px;
  if (walls.has(key)) return walls.get(key);
  const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(cols * px, rows * px) : globalThis.document?.createElement("canvas");
  const g = canvas?.getContext?.("2d");
  if (!g) return null;
  canvas.width = cols * px; canvas.height = rows * px;
  paintWall(g, cols, rows, THEMES[themeName] || THEMES.stone, px);
  if (walls.size > 8) walls.delete(walls.keys().next().value);
  walls.set(key, canvas);
  return canvas;
}

function paintWall(g, cols, rows, T, px) {
  const r = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x * px, y * px, w * px, h * px); };
  r(0, 0, cols, rows, T.mortar);
  // bricks: 16 by 8, every other row offset by half a brick
  const floorY = rows - 10, [bw, bh] = T.block || [16, 8];
  for (let row = 0; row * bh < floorY; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let x = -off; x < cols; x += bw) {
      const y = row * bh, k = hash(x, row);
      const base = T.wall[Math.floor(k * T.wall.length)];
      r(x + 1, y + 1, bw - 2, bh - 2, base);
      r(x + 1, y + 1, bw - 2, 1, T.hi);
      r(x + 1, y + 1, 1, bh - 2, T.hi);
      r(x + 1, y + bh - 2, bw - 2, 1, T.lo);
      if (k > 0.86) { r(x + 4 + Math.floor(k * 6), y + 2, 1, 2, T.mortar); r(x + 5 + Math.floor(k * 6), y + 4, 1, 2, T.mortar); }   // a crack
      if (k < 0.05) r(x + 2, y + 2, 4, 3, T.lo);   // a worn patch
    }
  }
  const {pillars, windows, banners} = layout(cols, rows);
  // windows: an arch with bars and darkness behind
  for (const w of windows) {
    r(w.x - 2, w.y - 2, w.w + 4, w.h + 4, T.pillar[2]);
    r(w.x, w.y, w.w, w.h, "#07080c");
    for (let i = 0; i < 4; i++) r(w.x + i, w.y - 2 + Math.max(0, 3 - i), w.w - i * 2, 1, T.pillar[1]);
    for (let bx = w.x + 3; bx < w.x + w.w - 1; bx += 4) r(bx, w.y + 2, 1, w.h - 2, "#3a3a44");
    r(w.x, w.y + Math.round(w.h / 2), w.w, 1, "#3a3a44");
    r(w.x - 3, w.y + w.h + 2, w.w + 6, 2, T.trim);
  }
  // banners: cloth with a lighter fold, a crest and a ragged hem
  for (const b of banners) {
    r(b.x - 2, b.y - 2, b.w + 4, 2, "#5a4630");
    r(b.x, b.y, b.w, b.h, T.banner);
    r(b.x + 2, b.y, 3, b.h, T.bannerHi);
    const cx = b.x + b.w / 2, cy = b.y + 14;
    for (let i = 0; i < 6; i++) r(Math.round(cx - i), cy - 6 + i, i * 2 + 1, 1, T.crest);
    for (let i = 0; i < 6; i++) r(Math.round(cx - 5 + i), cy + i, 11 - i * 2, 1, T.crest);
    for (let x = 0; x < b.w; x += 4) r(b.x + x, b.y + b.h, 2, 2 + (x / 4) % 2 * 2, T.banner);
  }
  // pillars: a shaft with a capital and a base, carved marks, and shading
  for (const x of pillars) {
    r(x, 0, 14, floorY, T.pillar[0]);
    r(x + 1, 0, 3, floorY, T.pillar[1]);
    r(x + 11, 0, 3, floorY, T.pillar[2]);
    for (let y = 10; y < floorY - 12; y += 16) { r(x + 6, y, 2, 1, T.trim); r(x + 6, y + 3, 1, 1, T.trim); r(x + 7, y + 5, 1, 2, T.trim); }
    r(x - 3, 6, 20, 4, T.pillar[1]); r(x - 3, 10, 20, 1, T.pillar[2]);
    r(x - 3, floorY - 6, 20, 6, T.pillar[1]); r(x - 3, floorY - 6, 20, 1, T.trim);
    if (T.accent === "snow") { r(x - 3, 4, 20, 2, "#e8f4fb"); for (let i = 0; i < 20; i += 3) r(x - 3 + i, 6, 1, 2 + (i % 2), "#cfe4f2"); }
  }
  // the floor ledge, and the theme's ground (snow, lava)
  r(0, floorY, cols, rows - floorY, T.floor[0]);
  for (let x = 0; x < cols; x += 12) { r(x + 1, floorY, 10, 1, T.hi); r(x, floorY + 1, 1, 5, T.mortar); }
  if (T.accent === "lava") {
    r(0, rows - 4, cols, 4, T.floor[1]);
    for (let x = 0; x < cols; x += 6) r(x, rows - 5, 3, 1, hash(x, 3) > 0.5 ? "#ff8a3a" : T.floor[1]);
    for (let i = 0; i < cols / 30; i++) { const x = Math.floor(hash(i, 9) * cols), y = Math.floor(hash(i, 11) * floorY); r(x, y, 3, 1, "#7a1e12"); r(x + 2, y + 1, 2, 1, "#7a1e12"); }
  } else if (T.accent === "snow") {
    r(0, floorY - 1, cols, 2, "#e8f4fb");
    r(0, rows - 4, cols, 4, T.floor[1]);
  }
  // darker corners
  for (let i = 0; i < 24; i++) {
    g.fillStyle = `rgba(0,0,0,${0.02 * (24 - i) / 24 * 6})`;
    g.fillRect(0, i * px * 2, cols * px, px * 2);
    g.fillRect(0, (rows - 1 - i * 2) * px, cols * px, px * 2);
  }
}

// The whole backdrop for a `w` by `h` canvas. `time` (seconds) makes the torches flicker.
// `torchesOnly` redraws just the torches: each one's patch of wall is put back from
// the cached wall first, then its glow and flame drawn on it, so the rest of the
// canvas is left alone between frames.
export function drawBackdrop(c, w, h, {theme = "stone", time = 0, px = 2, torchesOnly = false} = {}) {
  const cols = Math.ceil(w / px), rows = Math.ceil(h / px), T = THEMES[theme] || THEMES.stone;
  const wall = c.drawImage && wallCanvas(cols, rows, theme, px);
  const torches = layout(cols, rows).torches;
  if (torchesOnly && wall) for (const t of torches) {
    const [x, y, ww, hh] = torchPatch(t, px);
    const X = Math.max(0, x), Y = Math.max(0, y), W = Math.min(cols * px, x + ww) - X, H = Math.min(rows * px, y + hh) - Y;
    if (W > 0 && H > 0) c.drawImage(wall, X, Y, W, H, X, Y, W, H);
  }
  else if (wall) c.drawImage(wall, 0, 0);
  else { c.fillStyle = T.wall[0]; c.fillRect(0, 0, w, h); }
  const r = (x, y, ww, hh, col) => { c.fillStyle = col; c.fillRect(x * px, y * px, ww * px, hh * px); };
  for (const [i, t] of torches.entries()) {
    const f = 0.85 + 0.15 * Math.sin(time * 9 + i * 1.7) + 0.08 * Math.sin(time * 23 + i);
    if (c.createRadialGradient) {
      const gx = (t.x + 2) * px, gy = (t.y - 4) * px, rad = 46 * px * f;
      const glow = c.createRadialGradient(gx, gy, 2, gx, gy, rad);
      glow.addColorStop(0, `rgba(${T.glow},${0.32 * f})`); glow.addColorStop(1, `rgba(${T.glow},0)`);
      c.fillStyle = glow; c.fillRect(gx - rad, gy - rad, rad * 2, rad * 2);
    }
    r(t.x, t.y, 5, 2, "#4a3a2a"); r(t.x + 1, t.y + 2, 3, 4, "#3a2c20"); r(t.x + 2, t.y + 6, 1, 3, "#2a2018");   // the sconce
    const tall = 4 + Math.round(f * 3), sway = Math.round(Math.sin(time * 7 + i) * 1);
    r(t.x + 1, t.y - tall, 3, tall, theme === "lava" ? "#ff5a1e" : "#ff9a2a");
    r(t.x + 1 + sway, t.y - tall - 2, 2, 2, "#ff7a1a");
    r(t.x + 2, t.y - tall + 2, 1, tall - 2, "#ffe7a0");
  }
}
