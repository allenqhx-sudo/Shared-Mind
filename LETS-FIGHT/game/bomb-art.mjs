// The bomb and its blast, drawn in the blaster's style: black outline, grey and
// white shell, a magenta core, and a magenta ring with white glints when it goes off.
import {ORIGINAL} from "./hero.mjs";
import {craterRadius,craterPoints,craterReach} from "./crater-shape.mjs";

const PX = 2;
// A round grenade: white cap, light band, magenta core that blinks faster as the fuse runs out.
export const BOMB = [
  "...KK...",
  "..KLLK..",
  ".KKKKKK.",
  "KBLLLLGK",
  "KLLMMLGK",
  "KLLMMGNK",
  "KBLGGGNK",
  ".KKKKKK.",
];
// The core when it is dark between blinks.
const DARK = {...ORIGINAL, M: ORIGINAL.g};

function sprite(c, rows, pal, x0, y0) {
  rows.forEach((r, y) => {
    for (let x = 0; x < r.length; x++) if (r[x] !== ".") { c.fillStyle = pal[r[x]]; c.fillRect(x0 + x * PX, y0 + y * PX, PX, PX); }
  });
}

// Blinks speed up from about 3 to about 12 a second over the fuse.
export function bombLit(burnt) {
  const t = Math.max(0, burnt);
  return Math.floor(t * (6 + 9 * t)) % 2 === 0;
}

// (x, y) is the grenade's centre; `burnt` is how long its fuse has been burning.
export function drawBomb(c, x, y, burnt = 0) {
  const lit = bombLit(burnt), x0 = Math.round(x) - 8, y0 = Math.round(y) - 8;
  if (lit) {   // a soft magenta halo around the shell while the core is lit
    c.fillStyle = ORIGINAL.M;
    c.fillRect(x0 - 2, y0 + 8, 2, 4); c.fillRect(x0 + 16, y0 + 8, 2, 4); c.fillRect(x0 + 6, y0 + 16, 4, 2);
  }
  sprite(c, BOMB, lit ? ORIGINAL : DARK, x0, y0);
}

const ease = k => 1 - (1 - k) * (1 - k);
const hash = (i, seed) => { const v = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453; return v - Math.floor(v); };

// A pixel ring drawn row by row; on the left side, from just above the middle down,
// its inner edge is white, like the muzzle ring.
const half = (r, dy) => Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)) / PX) * PX;
function ring(c, x, y, r, width) {
  const cx = Math.round(x / PX) * PX, cy = Math.round(y / PX) * PX, R = Math.round(r / PX) * PX, inner = R - width;
  for (let dy = -R; dy <= R; dy += PX) {
    const o = half(R, dy), i = Math.abs(dy) < inner ? half(inner, dy) : -PX;
    c.fillStyle = ORIGINAL.M;
    c.fillRect(cx - o, cy + dy, o - i, PX); c.fillRect(cx + i + PX, cy + dy, o - i, PX);
    if (i >= 0 && dy > -R * 0.3) { c.fillStyle = ORIGINAL.w; c.fillRect(cx - i - PX, cy + dy, PX, PX); }
  }
}
function disk(c, x, y, r, color) {
  c.fillStyle = color;
  for (let dy = -r; dy <= r; dy += PX) {
    const half = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)) / PX) * PX;
    c.fillRect(Math.round(x / PX) * PX - half, Math.round((y + dy) / PX) * PX, half * 2 + PX, PX);
  }
}

// The blast: a white flash, then a magenta ring that sweeps out to `radius` while
// bolts with white heads and broken trails fly outward. `left` runs from 1 to 0.
export function drawBlast(c, x, y, left, seed = 0, radius = 135) {
  const k = 1 - Math.min(1, Math.max(0, left)), out = ease(k);
  c.save();
  c.globalAlpha = Math.min(1, left * 3);
  if (k < 0.22) {
    const r = Math.round(10 + 34 * k / 0.22);
    disk(c, x, y, r + 4, ORIGINAL.M);
    disk(c, x, y, r, ORIGINAL.w);
  }
  const r = 12 + (radius - 12) * out;
  ring(c, x, y, r, Math.max(PX, Math.round((10 - 8 * k) / PX) * PX));
  if (k < 0.6) ring(c, x, y, r * 0.55, PX);
  for (let i = 0; i < 16 && k > 0.08; i++) {
    const a = (i + hash(i, seed) * 0.6) * Math.PI / 8 + seed, d = r * (0.55 + 0.45 * hash(i + 7, seed));
    const cos = Math.cos(a), sin = Math.sin(a);
    const at = n => [Math.round((x + cos * n) / PX) * PX, Math.round((y + sin * n) / PX) * PX];
    c.fillStyle = ORIGINAL.M;
    for (const back of [14, 22, 28]) { const [px, py] = at(d - back); c.fillRect(px, py, PX, PX); }
    for (const back of [0, 3, 6]) { const [px, py] = at(d - back); c.fillRect(px - PX, py - PX, PX * 2, PX * 2); }
    if (i % 2 === 0) { c.fillStyle = ORIGINAL.w; const [gx, gy] = at(d + 1); c.fillRect(gx - PX / 2, gy - PX / 2, PX, PX); }
  }
  c.restore();
}

// Fire along the floor of a fresh crater, in the blast's colours: thin licking
// tongues and wider flames that sway and flicker (white-pink at the base, magenta
// at the tips), and ember dots that float up and fade. It burns hard for a few
// seconds, then dies down to a few small flames that keep burning.
export const FLAME_SECONDS = 8;   // from full blaze down to the embers that stay
const SMOULDER = 0.45;
const lit = new Map();
let lastSeen = -Infinity;

// Remembers when each crater first appeared. Craters already there when drawing
// starts (or resumes after a pause) are old: they only smoulder.
export function craterAges(craters, elapsed) {
  const quiet = elapsed - lastSeen > 1;
  lastSeen = elapsed;
  const keep = new Set();
  for (const c of craters || []) {
    const key = c.x + "," + c.y + "," + c.r;
    keep.add(key);
    if (!lit.has(key)) lit.set(key, quiet ? -Infinity : elapsed);
  }
  for (const key of lit.keys()) if (!keep.has(key)) lit.delete(key);
  return (craters || []).map(c => elapsed - lit.get(c.x + "," + c.y + "," + c.r));
}

const flicker = (t, p) => 0.62 + 0.24 * Math.sin(t * 11 + p * 6.3) + 0.14 * Math.sin(t * 23.7 + p * 17);

export function drawCraterFlames(c, crater, age, elapsed = 0, still = false, craters = []) {
  if (!(age >= 0)) return;
  const others = overlapping(crater, craters);
  // Full for 3 s, then down to the smoulder level by FLAME_SECONDS, and it stays there.
  const fade = age < 3 ? 1 : Math.max(SMOULDER, 1 - (age - 3) / (FLAME_SECONDS - 3) * (1 - SMOULDER));
  const t = still ? 0 : elapsed, seed = crater.x * 0.13 + crater.y * 0.07, size = 0.55 + 0.45 * fade;
  const n = 18;
  for (let i = 0; i < n; i++) {
    if (hash(i, seed) > fade + 0.05) continue;   // they go out one by one
    const a = Math.PI * (0.1 + 0.8 * (i + hash(i + 31, seed) * 0.7) / n);
    const edge = craterRadius(crater, a) - 1;   // just inside the ragged rim
    const bx = Math.round((crater.x + Math.cos(a) * edge) / PX) * PX, by = Math.round((crater.y + Math.sin(a) * edge) / PX) * PX;
    if (others.length && inCraters(bx, by - 3, others)) continue;   // that part of the rim is open now
    const wide = hash(i + 11, seed) > 0.5, p = hash(i + 5, seed);
    const tall = (wide ? 16 : 10) + hash(i + 17, seed) * (wide ? 22 : 18);
    const h = Math.max(PX, Math.round(tall * size * (still ? 0.8 : flicker(t, p)) / PX) * PX);
    const cells = wide ? 3 + 2 * Math.round(hash(i + 23, seed)) : 1;   // 3 or 5 across, so the layers centre
    for (let y = 0; y < h; y += PX) {
      const f = y / h;
      if (f > 0.6 && Math.sin(t * 19 + p * 40 + y) > (wide ? 0.75 : 0.45)) continue;   // a broken, flickering tip
      const sway = Math.round(Math.sin(t * 7 + p * 9 + y * 0.22) * f * 4 / PX) * PX;
      const across = 1 + 2 * Math.round((cells - 1) / 2 * Math.pow(1 - f, 0.7));
      const layer = (k, color) => { if (k < 1) return; c.fillStyle = color; c.fillRect(bx + sway - (k - 1) / 2 * PX, by - y - PX, k * PX, PX); };
      if (!wide) { layer(1, f < 0.4 ? ORIGINAL.P : ORIGINAL.M); continue; }
      layer(across, ORIGINAL.M);
      if (f < 0.7) layer(across > 1 ? across - 2 : 1, ORIGINAL.P);
      if (f < 0.35) layer(across - 4, ORIGINAL.w);
    }
  }
  if (still) return;
  // Embers: dots rising from the rim, drifting and fading out.
  for (let i = 0; i < 16; i++) {
    if (hash(i + 50, seed) > fade * 0.8) continue;
    const period = 0.7 + hash(i + 60, seed) * 0.8, u = ((t + hash(i + 70, seed) * period) % period) / period;
    const a = Math.PI * (0.12 + 0.76 * hash(i + 80, seed));
    const edge = craterRadius(crater, a);
    const x = crater.x + Math.cos(a) * edge + Math.sin(t * 3 + i) * 6 * u, y = crater.y + Math.sin(a) * edge - 10 - u * 44;
    if (others.length && inCraters(crater.x + Math.cos(a) * edge, crater.y + Math.sin(a) * edge - 3, others)) continue;
    if (u > 0.85) continue;
    c.fillStyle = u < 0.3 && i % 3 === 0 ? ORIGINAL.w : ORIGINAL.M;
    c.fillRect(Math.round(x / PX) * PX, Math.round(y / PX) * PX, PX, PX);
  }
}

// A shot hitting someone: a small magenta ring like the muzzle's, and a few sparks.
export function drawHit(c, x, y, left, seed = 0) {
  const k = 1 - Math.min(1, Math.max(0, left)), out = ease(k);
  c.save();
  c.globalAlpha = Math.min(1, left * 3);
  if (k < 0.3) disk(c, x, y, 4, ORIGINAL.w);
  ring(c, x, y, 4 + 10 * out, k < 0.5 ? 4 : 2);
  for (let i = 0; i < 8; i++) {
    const a = (i + hash(i, seed) * 0.5) * Math.PI / 4 + seed, d = 6 + 22 * out * (0.6 + 0.4 * hash(i + 9, seed));
    c.fillStyle = i % 2 ? ORIGINAL.M : ORIGINAL.w;
    c.fillRect(Math.round((x + Math.cos(a) * d) / PX) * PX, Math.round((y + Math.sin(a) * d) / PX) * PX, PX * (i % 2 ? 2 : 1), PX * (i % 2 ? 2 : 1));
  }
  c.restore();
}

// Depth for a crater: a scorched rim on the page around it, a shadowed inner wall
// (deepest under the top edge, like an overhang), and a dark line along the edge.
// Where craters overlap, the shared part is open: each crater's shading is drawn on
// its own small canvas with the overlapping craters cut out, so only the outer edge
// of the merged hole is shaded. The canvases are cached.
function shadePaths(c, crater) {
  const {x, y, r} = crater, pts = craterPoints(crater);
  const scaled = (k, dy = 0) => pts.map(([px, py]) => [x + (px - x) * k, y + (py - y) * k + dy]);
  const trace = list => { list.forEach(([px, py], i) => i ? c.lineTo(px, py) : c.moveTo(px, py)); c.closePath(); };
  c.beginPath(); trace(scaled(1.16)); trace(pts);
  const scorch = c.createRadialGradient(x, y, r * 0.98, x, y, r * 1.17);
  scorch.addColorStop(0, "rgba(40,10,18,.5)"); scorch.addColorStop(0.45, "rgba(40,10,18,.2)"); scorch.addColorStop(1, "rgba(40,10,18,0)");
  c.fillStyle = scorch; c.fill("evenodd");
  c.beginPath(); trace(pts); trace(scaled(0.86, r * 0.12));
  const wall = c.createLinearGradient(0, y - r, 0, y + r);
  wall.addColorStop(0, "rgba(10,4,12,.62)"); wall.addColorStop(0.5, "rgba(10,4,12,.35)"); wall.addColorStop(1, "rgba(10,4,12,.12)");
  c.fillStyle = wall; c.fill("evenodd");
  c.beginPath(); trace(pts);
  c.lineWidth = 2; c.strokeStyle = "rgba(10,4,12,.55)"; c.stroke();
}
export function overlapping(crater, craters) {
  return (craters || []).filter(o => o !== crater && !(o.x === crater.x && o.y === crater.y && o.r === crater.r) &&
    Math.hypot(o.x - crater.x, o.y - crater.y) < craterReach(o) + craterReach(crater) * 1.17);
}
function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const el = globalThis.document?.createElement("canvas");
  if (el) { el.width = w; el.height = h; }
  return el || null;
}
const shades = new Map();
export function drawCraterShade(c, crater, craters = [crater]) {
  if (!c.createLinearGradient || !c.beginPath || !c.fill) return;
  const others = overlapping(crater, craters);
  if (!others.length || !c.drawImage) { c.save(); shadePaths(c, crater); c.restore(); return; }
  const key = [crater, ...others].map(o => o.x + "," + o.y + "," + o.r).join("|");
  let entry = shades.get(key);
  if (!entry) {
    const pad = Math.ceil(crater.r * 1.2 + 4), canvas = makeCanvas(pad * 2, pad * 2), g = canvas?.getContext("2d");
    if (!g) { c.save(); shadePaths(c, crater); c.restore(); return; }
    g.translate(pad - crater.x, pad - crater.y);
    shadePaths(g, crater);
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "#000";
    for (const o of others) {
      g.beginPath();
      craterPoints(o).forEach(([px, py], i) => i ? g.lineTo(px, py) : g.moveTo(px, py));
      g.closePath(); g.fill();
    }
    entry = {canvas, x: crater.x - pad, y: crater.y - pad};
    shades.set(key, entry);
    if (shades.size > 120) shades.delete(shades.keys().next().value);
  }
  c.drawImage(entry.canvas, entry.x, entry.y);
}
// Whether a point lies inside any of these craters' outlines.
export function inCraters(x, y, craters) {
  return craters.some(o => { const dx = x - o.x, dy = y - o.y; return Math.hypot(dx, dy) < craterRadius(o, Math.atan2(dy, dx)) - 1; });
}
