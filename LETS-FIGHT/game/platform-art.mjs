// The look of a standable platform: a mossy pixel lip like a tile set's ground top,
// laid along the platform's top edge. Rounded moss clumps with light caps, a few
// cobbles poking through, a strip of soil below, and (on tall elements) some moss
// hanging down. Most of it sits above the edge so the page's own content stays
// readable. Colours are saturated to match the game.

export const PLATFORM_THEMES = {
  moss: {L: "#d4ff5a", G: "#74e23a", g: "#2c9a34", c: "#8fd8c0", C: "#4f8f88", S: "#6a1f8a", s: "#34104a", o: "#14061c"},
  magenta: {L: "#ffc2ec", G: "#f0309c", g: "#9a0e5c", c: "#ffd6a0", C: "#c07a4a", S: "#2a1a6e", s: "#140c3a", o: "#0a0612"},
};
// Rows above the platform's top edge, and below it.
export const LIP_ABOVE = 7, LIP_BELOW = 6;

const hash = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

// The lip as a grid of palette keys, `cols` wide.
function lip(cols, seed, drips, ends = true, A = LIP_ABOVE, B = LIP_BELOW) {
  const rows = A + B + (drips ? 6 : 0), g = Array.from({length: rows}, () => Array(cols).fill("."));
  const thin = A < LIP_ABOVE;
  const set = (x, y, v) => { if (x >= 0 && x < cols && y >= 0 && y < rows) g[y][x] = v; };
  // moss clumps along the top: rounded humps 5 to 9 wide, 2 to 3 high
  const top = Array(cols).fill(3);
  for (let p = 0, i = 0; p < cols; i++) {
    const size = 5 + Math.floor(hash(i, seed) * 5), h = 2 + (thin ? 0 : Math.round(hash(i, seed + 1)));
    for (let x = 0; x < size; x++) {
      const t = (x + 0.5) / size;
      top[p + x] = Math.min(top[p + x] ?? 9, (thin ? 3 : 4) - Math.round(Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) * h));
    }
    p += size - 1;
  }
  for (let x = 0; x < cols; x++) {
    const end = !ends ? 0 : x === 0 || x === cols - 1 ? 2 : x === 1 || x === cols - 2 ? 1 : 0;
    top[x] = Math.max(0, top[x]) + end;
  }
  // the moss's lower edge waves down into the soil
  const wave = thin ? 0.5 : 1, mossEnd = x => A + Math.round(wave * (1.2 * Math.sin(x * 0.55 + seed) + 0.8 * Math.sin(x * 1.3 + seed * 2)));
  for (let x = 0; x < cols; x++) {
    const m = mossEnd(x);
    for (let y = top[x]; y < A + B; y++) {
      const d = y - top[x];
      set(x, y, y >= m ? (y === A + B - 1 ? "s" : "S") : d === 0 ? "o" : d === 1 ? "L" : y === m - 1 ? "g" : "G");
    }
    if (top[x] > 0) set(x, top[x] - 1, ".");
  }
  // rounded cobbles set into the soil
  for (let x = 2 + Math.floor(hash(seed, 3) * 4); x < cols - 4; x += (thin ? 9 : 6) + Math.floor(hash(x, seed + 4) * 5)) {
    const y = A + (thin ? 0 : 1 + Math.floor(hash(x, seed + 6) * 2));
    for (const [dx, dy, v] of [[1, 0, "c"], [2, 0, "c"], [0, 1, "c"], [1, 1, "C"], [2, 1, "C"], [3, 1, "C"], [1, 2, "C"], [2, 2, "C"], [1, 3, "s"], [2, 3, "s"]])
      if (g[y + dy]?.[x + dx] === "S" || g[y + dy]?.[x + dx] === "s") set(x + dx, y + dy, v);
  }
  // an outline down each end
  if (ends) for (let y = top[0]; y < A + B; y++) { set(0, y, "o"); set(cols - 1, y, "o"); }
  for (let x = 0; x < cols; x++) set(x, A + B - 1, g[A + B - 1][x] === "." ? "." : "o");
  // moss hanging below, for tall elements
  if (drips) for (let x = 3; x < cols - 3; x++) {
    if (hash(x, seed + 9) < 0.82) continue;
    const len = 2 + Math.floor(hash(x, seed + 3) * 5);
    for (let k = 0; k < len; k++) set(x, A + B + k, k === len - 1 ? "L" : "G");
    set(x - 1, A + B, "G");
  }
  return g;
}

// Draws the lip for a platform whose top edge runs from (x, y) for `w` screen
// pixels. `drips` hangs a little moss below (for tall elements).
export function drawPlatform(c, x, y, w, {px = 2, theme = "moss", drips = false, seed = 0} = {}) {
  const T = PLATFORM_THEMES[theme] || PLATFORM_THEMES.moss, cols = Math.max(6, Math.round(w / px));
  const g = lip(cols, seed, drips), y0 = Math.round(y - LIP_ABOVE * px);
  g.forEach((row, r) => {
    for (let i = 0; i < cols;) {
      const v = row[i], s0 = i;
      while (i < cols && row[i] === v) i++;
      if (v !== ".") { c.fillStyle = T[v]; c.fillRect(x + s0 * px, y0 + r * px, (i - s0) * px, px); }
    }
  });
}

// The pieces the page's platforms are dressed with: a long middle strip that tiles
// across (with and without hanging moss) and rounded caps for the two ends. Each is
// an array of rows of palette keys, one key per sprite pixel.
// The row of each lip whose top is the moss surface people stand on.
export const LIP_WALK = 2, THIN_WALK = 1;
export const CAP_COLS = 6, STRIP_COLS = 160, DRIP_ROWS = 6;
export function platformPieces() {
  const strip = lip(STRIP_COLS, 4, false, false), drips = lip(STRIP_COLS, 4, true, false);
  const ends = lip(CAP_COLS * 2, 7, false, true);
  const rows = g => g.map(r => r.join(""));
  return {
    strip: rows(strip), drips: rows(drips),
    left: rows(ends.map(r => r.slice(0, CAP_COLS))), right: rows(ends.map(r => r.slice(CAP_COLS))),
  };
}

// For text and headings: the same mossy lip, thinner (fewer rows of moss and soil),
// standing above the line's top edge so the words stay clear.
export const THIN_ABOVE = 5, THIN_BELOW = 3, THIN_ROWS = THIN_ABOVE + THIN_BELOW;
export function thinPieces() {
  const rows = g => g.map(r => r.join(""));
  const ends = lip(CAP_COLS * 2, 7, false, true, THIN_ABOVE, THIN_BELOW);
  return {
    strip: rows(lip(STRIP_COLS, 4, false, false, THIN_ABOVE, THIN_BELOW)),
    left: rows(ends.map(r => r.slice(0, CAP_COLS))), right: rows(ends.map(r => r.slice(CAP_COLS))),
  };
}
