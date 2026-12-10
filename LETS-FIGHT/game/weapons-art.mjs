// Two weapons that drop from the sky, drawn in the same grey-and-white pixel style
// as the hero's pistol (keys from ORIGINAL in hero.mjs):
//   the RAY GUN, a long rifle with a scope (after the first gun of the creator's
//   weapon sheet): one straight magenta ray, two health cells per hit;
//   the BALL GUN, a short blaster with a drum (after the fifth gun): a big ball
//   that blows a hole where it hits the page's edge and bursts into small balls
//   that bounce once.
// Also the dropped weapon on the ground, its arrows, and the LEVEL UP sign.
import {ORIGINAL} from "./hero.mjs";
import {glyphRows} from "./topbar-art.mjs";

// The game's pixel font, plus a "+" it does not have.
const PLUS = ["...", ".w.", "www", ".w.", "..."];
const rowsOf = ch => ch === "+" ? PLUS : glyphRows(ch);
const FONT_GLYPH = {
  width: text => [...text.toUpperCase()].reduce((n, ch) => n + rowsOf(ch)[0].length + 1, -1),
  draw(c, text, x, y, px, color) {
    let cx = 0;
    for (const ch of text.toUpperCase()) {
      const rows = rowsOf(ch);
      rows.forEach((r, j) => [...r].forEach((v, i) => { if (v !== ".") { c.fillStyle = color; c.fillRect(x + (cx + i) * px, y + j * px, px, px); } }));
      cx += rows[0].length + 1;
    }
  },
};

export const PX = 2;            // screen pixels per sprite pixel, as the hero
const C = ORIGINAL;

// Keys: K outline, N mid grey, B light grey, G grey, g dark grey, L white,
// M magenta, Y white stripe, w white glint. The grip sits where the pistol's does.
export const RAY_GUN = [
  "....KKKKK.........",
  "...KLLLMLK........",
  "..KKKKKKKKKKKKKKK.",
  ".KBLLLLLGGGGGGGLMK",
  ".KNLKKKKKKKKKKKKK.",
  "KGKKLLLLMK........",
  ".KKKBYK...........",
  "...KKK............",
];
export const BALL_GUN = [
  "...KKKKKKK...",
  "..KLLLLLLLKKK",
  ".KBLLGGGGGLMK",
  "KKKKKKKKKKKK.",
  "KMwMKLLLMK...",
  "KMMMKBYK.....",
  ".KKKKKKK.....",
  "...KKK.......",
];
// Rows above the pistol's top row: lay these guns 2 rows higher than GUN_AT.
export const GUN_LIFT = 2;
// The muzzle (the barrel's tip) in each sprite, in sprite pixels.
export const MUZZLE_OF = {ray: {x: 18, y: 3}, ball: {x: 13, y: 2}};
export const WEAPON_SPRITES = {ray: RAY_GUN, ball: BALL_GUN};

export function paint(c, rows, x, y, px = PX, pal = C) {
  rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== ".") { c.fillStyle = pal[r[i]] || r[i]; c.fillRect(x + i * px, y + j * px, px, px); } });
}
const box = (c, x, y, w, h, color) => { c.fillStyle = color; c.fillRect(Math.round(x), Math.round(y), w, h); };

// The ray: a big burst at the muzzle, sparks spiralling round the first stretch,
// then one thick straight beam: a pink glow, a magenta body and a white core. It
// holds for most of its life, flickering, then thins out. `age` 0..1 over its life.
export function drawRay(c, x, y, length, dir, age, seed = 0) {
  const hold = age < .75, thin = hold ? 1 : Math.max(0, 1 - (age - .75) / .25);
  const flick = hold && Math.floor(age * 40) % 3 === 0 ? 2 : 0;
  const glow = Math.round((7 + flick / 2) * thin) * 2, body = Math.round(5 * thin) * 2, core = Math.round(2 * thin) * 2;
  c.save(); c.translate(Math.round(x), Math.round(y)); c.scale(dir, 1);
  if (glow) box(c, 0, -glow / 2, length, glow, "#ff7cc0");
  if (body) box(c, 0, -body / 2, length, body, C.M);
  if (core) box(c, 4, -core / 2, length - 4, core, C.w);
  // the end where it strikes: a ragged flare
  if (thin > .3) for (let i = 0; i < 6; i++) box(c, length - 4 + (i % 3) * 2, -glow / 2 - 2 + i * (glow + 4) / 6, 4, 2, i % 2 ? C.M : C.w);
  // the muzzle burst: a fan of long spikes, biggest when the shot leaves
  const burst = age < .2 ? 1 : Math.max(0, 1 - (age - .2) * 1.5);
  for (let i = 0; i < 9; i++) {
    const a = (i - 4) * .36, r = (12 + ((i * 5 + seed) % 4) * 4) * burst;
    for (let k = 4; k < r; k += 2) box(c, Math.cos(a) * k - 2, Math.sin(a) * k - 1, 2, 2, i % 3 ? C.M : C.w);
  }
  // the spiral of sparks round the first 120 pixels, turning with age
  const turn = age * 18;
  for (let s = 10; s < Math.min(length, 130); s += 2) {
    const ph = s * .14 - turn, r = (glow / 2 + 6) * (1 - s / 150);
    const yy = Math.sin(ph) * r;
    box(c, s, Math.round(yy / 2) * 2 - 1, 2, 2, Math.cos(ph) > 0 ? C.w : C.M);
  }
  for (let i = 0; i < 10; i++) {
    const sx = 30 + ((i * 53 + seed * 17 + Math.floor(age * 12) * 29) % Math.max(40, length - 40)), sy = ((i * 7 + seed) % 7 - 3) * (glow / 4 + 2);
    box(c, sx, sy - 1, 2, 2, i % 2 ? C.M : C.w);
  }
  c.restore();
}

// The big ball: a magenta ring with a pale inside and a white glint, wobbling as it flies.
export function drawBigBall(c, x, y, t, r = 9) {
  c.save(); c.translate(Math.round(x / PX) * PX, Math.round(y / PX) * PX);
  const wob = Math.round(Math.sin(t * 20));
  for (let j = -r - 1; j <= r + 1; j++) for (let i = -r - 1; i <= r + 1; i++) {
    const d = Math.hypot(i, j * (1 + wob * .06));
    if (d > r + .5) continue;
    c.fillStyle = d > r - 1.6 ? C.M : d > r - 3 ? "#ff7cc0" : "#ffd3ea";
    c.fillRect(i * PX, j * PX, PX, PX);
  }
  box(c, -r * .45 * PX, -r * .55 * PX, PX * 2, PX * 2, C.w); box(c, -r * .45 * PX + PX * 2, -r * .55 * PX - PX, PX, PX, C.w);
  // a trail of rings behind it, like the reference shot
  c.restore();
}
export function drawRing(c, x, y, r, color = C.M) {
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const d = Math.hypot(i, j);
    if (d <= r + .4 && d > r - 1.2) box(c, Math.round(x / PX) * PX + i * PX, Math.round(y / PX) * PX + j * PX, PX, PX, color);
  }
}
// A small ball: a 4 by 4 magenta dot with a glint.
export function drawSmallBall(c, x, y) {
  const X = Math.round(x / PX) * PX - PX * 2, Y = Math.round(y / PX) * PX - PX * 2;
  box(c, X + PX, Y, PX * 2, PX * 4, C.M); box(c, X, Y + PX, PX * 4, PX * 2, C.M); box(c, X + PX, Y + PX, PX, PX, C.w);
}
// A little pop where a small ball ends.
export function drawPop(c, x, y, age) {
  const r = 2 + age * 5;
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; box(c, x + Math.cos(a) * r * PX, y + Math.sin(a) * r * PX, PX, PX, i % 2 ? C.M : C.w); }
}

// The weapon lying on a platform: the gun, bobbing, with a soft pulsing outline of white.
export function drawPickup(c, x, y, kind, t) {
  const rows = WEAPON_SPRITES[kind], w = rows[0].length * PX, h = rows.length * PX;
  const bob = Math.round(Math.sin(t * 4) * 1.5) * PX, X = Math.round(x - w / 2), Y = Math.round(y - h - 6 + bob);
  const glow = (Math.sin(t * 6) + 1) / 2;
  c.save(); c.globalAlpha = .35 + glow * .4;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) paint(c, rows.map(r => r.replace(/[^.]/g, "Y")), X + dx * PX, Y + dy * PX);
  c.restore();
  paint(c, rows, X, Y);
  // a shadow on the platform
  c.save(); c.globalAlpha = .25; box(c, X + 4, y - 2, w - 8, 2, "#000"); c.restore();
}
// The arrow over a dropped weapon: a chunky white down arrow with a magenta edge, bouncing.
const DOWN = [
  "..MMMMM..",
  "..MwwwM..",
  "..MwwwM..",
  "MMMwwwMMM",
  ".MwwwwwM.",
  "..MwwwM..",
  "...MwM...",
  "....M....",
];
export function drawDropArrow(c, x, y, t) {
  const bounce = Math.round(Math.abs(Math.sin(t * 5)) * 4) * PX;
  paint(c, DOWN, Math.round(x - DOWN[0].length * PX / 2), Math.round(y - DOWN.length * PX - bounce));
}
// The guide by the player: a small arrow circling the hero, pointing at the weapon.
const POINT = [
  "MM....",
  "MwMM..",
  "MwwwMM",
  "MwMM..",
  "MM....",
];
export function drawGuideArrow(c, x, y, angle, t) {
  const r = 30 + Math.sin(t * 6) * 2;
  c.save(); c.translate(Math.round(x + Math.cos(angle) * r), Math.round(y + Math.sin(angle) * r));
  c.rotate(Math.round(angle / (Math.PI / 4)) * (Math.PI / 4));
  paint(c, POINT, -6, -5);
  c.restore();
}
// At the screen's edge when the weapon is out of sight: the same arrow, pinned to the edge.
export function drawEdgeArrow(c, x, y, angle) {
  c.save(); c.translate(Math.round(x), Math.round(y)); c.rotate(Math.round(angle / (Math.PI / 4)) * (Math.PI / 4));
  paint(c, POINT, -6, -5, PX * 1.5);
  c.restore();
}

// LEVEL UP over the hero: pixel letters in white with a magenta outline and a dark
// shadow, an up arrow beside them; it rises, blinks twice, and goes. `age` 0..1.
const UP = [
  "...M...",
  "..MwM..",
  ".MwwwM.",
  "MwwwwwM",
  "MMwwwMM",
  "..MwM..",
  "..MwM..",
  "..MMM..",
];
export function drawLevelUp(c, x, y, age, px = 2) {
  if (age < 0 || age >= 1) return;
  if (age > .7 && Math.floor(age * 20) % 2) return;
  const rise = Math.round(Math.min(1, age / .25) * 4) * px;
  const text = "LEVEL UP", w = FONT_GLYPH.width(text), arrowW = UP[0].length;
  // (x, y) is the top of the hero's head: the sign sits just above it, centred
  const total = w + 2 + arrowW, X = Math.round(x - total * px / 2), Y = Math.round(y - 9 * px - rise);
  // outline and shadow, then the letters
  const draw = (dx, dy, color) => FONT_GLYPH.draw(c, text, X + dx * px, Y + 2 * px + dy * px, px, color);
  draw(1, 2, "#0a080c");
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [1, -1], [-1, 1]]) draw(dx, dy, C.M);
  draw(0, 0, "#ffffff");
  const ab = Math.round(Math.sin(age * 30)) * px;
  paint(c, UP, X + (w + 2) * px, Y - ab, px);
}

// ---- two more things that drop: the bomb upgrade and the health potion -------------
// The upgraded bomb: the grenade with a gold band and three magenta pips, one for each
// of its three blasts (it goes off, then bounces and goes off twice more).
export const MEGA_BOMB = [
  "...KK.K.",
  "..KLLKwK",
  ".KKKKKK.",
  "KBLLLLGK",
  "KOOOOOOK",
  "KLMLMLMK",
  "KBLGGGNK",
  ".KKKKKK.",
];
export const POTION = [
  "...KKK...",
  "..KLLLK..",
  "...KBK...",
  "..KLLLK..",
  ".KLwRRRK.",
  "KLwRRRRRK",
  "KLRRRRRRK",
  "KRRRRRRrK",
  ".KRRRRrK.",
  "..KKKKK..",
];
const EXTRA = {...C, O: "#f2b31c", R: "#e8212b", r: "#a3121b"};
// The sword as it lies on the ground: the hilt and a short blade.
export const SWORD_ICON = [
  ".KKKKKKKKKKKKKKKKK.",
  "KBLLLMLKPPMMMMMMMMK",
  "KNGGGGGKwwwwwwwwwwM",
  ".KKKKKKKKKKKKKKKKK.",
];
export const ITEM_SPRITES = {ray: RAY_GUN, ball: BALL_GUN, bomb: MEGA_BOMB, potion: POTION, sword: SWORD_ICON};
export function drawItem(c, kind, x, y, px = PX) { paint(c, ITEM_SPRITES[kind], x, y, px, EXTRA); }

// The dropped item on a platform, bobbing in a pulsing white outline.
export function drawDrop(c, x, y, kind, t) {
  const rows = ITEM_SPRITES[kind], w = rows[0].length * PX, h = rows.length * PX;
  const bob = Math.round(Math.sin(t * 4) * 1.5) * PX, X = Math.round(x - w / 2), Y = Math.round(y - h - 6 + bob);
  const glow = (Math.sin(t * 6) + 1) / 2;
  c.save(); c.globalAlpha = .35 + glow * .4;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) paint(c, rows.map(r => r.replace(/[^.]/g, "Y")), X + dx * PX, Y + dy * PX, PX, EXTRA);
  c.restore();
  paint(c, rows, X, Y, PX, EXTRA);
  c.save(); c.globalAlpha = .25; box(c, X + 4, y - 2, w - 8, 2, "#000"); c.restore();
}

// Off screen, the guide stays on screen: a badge pinned to the edge nearest the item,
// with the item's icon, an arrow pointing at it, and how far it is (in metres of page).
export function drawOffscreen(c, x, y, angle, kind, metres, t, px = PX) {
  const rows = ITEM_SPRITES[kind], iw = rows[0].length, ih = rows.length;
  const text = metres + "M", tw = FONT_GLYPH.width(text);
  const w = Math.max(iw, tw) + 6, h = ih + 12;
  const X = Math.round(x - w * px / 2), Y = Math.round(y - h * px / 2);
  const pulse = Math.floor(t * 4) % 2;
  box(c, X - px, Y - px, (w + 2) * px, (h + 2) * px, C.M);
  box(c, X, Y, w * px, h * px, "#0a080c");
  paint(c, rows, X + Math.round((w - iw) / 2) * px, Y + 2 * px, px, EXTRA);
  FONT_GLYPH.draw(c, text, X + Math.round((w - tw) / 2) * px, Y + (ih + 5) * px, px, "#ffffff");
  // the arrow outside the badge, on the side facing the item
  const ax = x + Math.cos(angle) * ((w / 2 + 5 + pulse) * px), ay = y + Math.sin(angle) * ((h / 2 + 5 + pulse) * px);
  c.save(); c.translate(Math.round(ax), Math.round(ay)); c.rotate(Math.round(angle / (Math.PI / 4)) * (Math.PI / 4));
  paint(c, POINT, -6, -5, px);
  c.restore();
}

// A number rising from a player: "-2" in magenta, "+3" in green, the game's pixel font.
export function drawFloat(c, text, x, y, age, color, px = PX) {
  if (age < 0 || age >= 1) return;
  const w = FONT_GLYPH.width(text), X = Math.round(x - w * px / 2), Y = Math.round(y - age * 14 * px);
  FONT_GLYPH.draw(c, text, X + px, Y + px, px, "#0a080c");
  FONT_GLYPH.draw(c, text, X, Y, px, color);
}

// ---- cuts that are not round: the ray's straight trench and the sword's fan ---------
// Both are drawn in the bomb crater's style: a scorched rim on the page, a shadowed
// inner wall under the top edge, a dark line along the edge, and magenta flames
// standing on the edges that face up.
const hashS = (i, seed) => { const v = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453; return v - Math.floor(v); };
export function tracePts(c, pts) { c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); }
// The straight trench of a ray: from x0 to x1 at height y, `half` above and below.
export function trenchPoints(x0, x1, y, half = 12) {
  const a = Math.min(x0, x1), b = Math.max(x0, x1), pts = [];
  for (let x = a; x < b; x += 8) pts.push([x, y - half + (hashS(x, y) > .7 ? 2 : 0)]);
  pts.push([b, y - half], [b, y + half]);
  for (let x = b; x > a; x -= 8) pts.push([x, y + half - (hashS(x + 1, y) > .7 ? 2 : 0)]);
  pts.push([a, y + half]);
  return pts;
}
// The fan a sword swing cuts: centred on the hand, `r` long, from angle a0 to a1.
export function fanPoints(x, y, r, a0, a1) {
  const pts = [[x, y]], n = Math.max(8, Math.round(Math.abs(a1 - a0) * r / 10));
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, rr = r * (1 + (hashS(i, r) - .5) * .06); pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]); }
  return pts;
}
export function drawCutShade(c, pts) {
  const ys = pts.map(p => p[1]), top = Math.min(...ys), bottom = Math.max(...ys);
  c.save();
  // the scorched rim, outside the hole
  c.lineJoin = "round";
  for (const [w, a] of [[16, .12], [10, .2], [5, .3]]) { tracePts(c, pts); c.lineWidth = w; c.strokeStyle = `rgba(40,10,18,${a})`; c.stroke(); }
  c.restore();
}
export function drawCutWall(c, pts) {
  const ys = pts.map(p => p[1]), top = Math.min(...ys), bottom = Math.max(...ys);
  c.save(); tracePts(c, pts); c.clip();
  const xs = pts.map(p => p[0]);
  const wall = c.createLinearGradient(0, top, 0, Math.min(bottom, top + 40));
  wall.addColorStop(0, "rgba(10,4,12,.62)"); wall.addColorStop(.5, "rgba(10,4,12,.35)"); wall.addColorStop(1, "rgba(10,4,12,.12)");
  c.fillStyle = wall; c.fillRect(Math.min(...xs), top, Math.max(...xs) - Math.min(...xs), bottom - top);
  c.restore();
  tracePts(c, pts); c.lineWidth = 2; c.strokeStyle = "rgba(10,4,12,.55)"; c.stroke();
}
const flick = (t, p) => .62 + .24 * Math.sin(t * 11 + p * 6.3) + .14 * Math.sin(t * 23.7 + p * 17);
// Flames along the floor of the hole (the edges with page material below them),
// one tuft every ~40 px of edge, standing up into the hole like the bomb's.
function insidePoly(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const floorCache = new WeakMap(), GAP = 40;
// The spots for flames, worked out once per outline.
function flameSpots(pts) {
  let spots = floorCache.get(pts);
  if (spots) return spots;
  spots = [];
  let carry = 0, k = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length], len = Math.hypot(x1 - x0, y1 - y0);
    for (let s = GAP - carry; s < len; s += GAP) {
      const x = x0 + (x1 - x0) * s / len, y = y0 + (y1 - y0) * s / len;
      // a floor: the hole is just above this point, the page just below it
      if (insidePoly(pts, x, y - 4) && !insidePoly(pts, x, y + 4)) spots.push([Math.round(x / PX) * PX, Math.round(y / PX) * PX, hashS(k, x0 + y0)]);
      k++;
    }
    carry = (carry + len) % GAP;
  }
  floorCache.set(pts, spots);
  return spots;
}
export function drawCutFlames(c, pts, age, t) {
  if (!(age >= 0)) return;
  const fade = age < 3 ? 1 : Math.max(.45, 1 - (age - 3) / 5 * .55), size = .55 + .45 * fade;
  for (const [bx, by, p] of flameSpots(pts)) {
    if (p > fade + .05) continue;
    const wide = p > .5, h = Math.max(PX, Math.round(((wide ? 16 : 10) + p * 18) * size * flick(t, p) / PX) * PX);
    for (let y = 0; y < h; y += PX) {
      const f = y / h;
      if (f > .6 && Math.sin(t * 19 + p * 40 + y) > (wide ? .75 : .45)) continue;
      const sway = Math.round(Math.sin(t * 7 + p * 9 + y * .22) * f * 4 / PX) * PX;
      const across = wide ? 1 + 2 * Math.round(Math.pow(1 - f, .7)) : 1;
      c.fillStyle = f < .4 && !wide ? C.P : C.M; c.fillRect(bx + sway - (across - 1) / 2 * PX, by - y - PX, across * PX, PX);
      if (wide && f < .35) { c.fillStyle = C.w; c.fillRect(bx + sway, by - y - PX, PX, PX); }
    }
  }
}

// The scorched rim and the shadowed wall of a cut never change: they are drawn
// once onto a small canvas of their own and then simply copied each frame.
const shadeCache = new Map();
export function drawCutShading(c, pts, key) {
  let entry = shadeCache.get(key);
  if (!entry) {
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), pad = 12;
    const left = Math.floor(Math.min(...xs)) - pad, top = Math.floor(Math.min(...ys)) - pad;
    const w = Math.ceil(Math.max(...xs)) + pad - left, h = Math.ceil(Math.max(...ys)) + pad - top;
    const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : globalThis.document?.createElement("canvas");
    const g = canvas?.getContext?.("2d");
    if (!g) { drawCutShade(c, pts); drawCutWall(c, pts); return; }
    canvas.width = w; canvas.height = h;
    g.translate(-left, -top);
    drawCutShade(g, pts); drawCutWall(g, pts);
    entry = {canvas, left, top};
    shadeCache.set(key, entry);
    if (shadeCache.size > 80) shadeCache.delete(shadeCache.keys().next().value);
  }
  c.drawImage(entry.canvas, entry.left, entry.top);
}

// ---- the light sword ----------------------------------------------------------------
// The hilt in the hand (grey and white, like the guns), the blade drawn to any length:
// a pink glow, a magenta body and a white core, with a rounded tip.
export const SWORD_HILT = [
  ".KKKKKKK",
  "KBLLLMLK",
  "KNGGGGGK",
  ".KKKKKKK",
];
export const SWORD_BASE = 18, SWORD_MAX = 150;
// Draws the sword from the hand at (x, y), pointing at `angle`, the blade `length` long.
export function drawSword(c, x, y, angle, length, px = PX) {
  c.save(); c.translate(Math.round(x), Math.round(y)); c.rotate(angle);
  paint(c, SWORD_HILT, -4 * px, -2 * px, px);
  const L = Math.round(length / px) * px, x0 = 4 * px;
  box(c, x0, -3 * px, L, 6 * px, "#ff7cc0");
  box(c, x0, -2 * px, L + px, 4 * px, C.M);
  box(c, x0, -px, L + px, 2 * px, C.w);
  box(c, x0 + L + px, -px, px, 2 * px, C.M);
  c.restore();
}
// The swing: a fan of fading blade copies from a0 to where the blade is now.
export function drawSwing(c, x, y, a0, a1, k, length, steps = 10) {
  const now = a0 + (a1 - a0) * Math.min(1, k);
  c.save();
  for (let i = 0; i < steps; i++) {
    const a = a0 + (now - a0) * i / steps;
    c.globalAlpha = .12 + .5 * i / steps;
    c.fillStyle = i % 2 ? "#ff7cc0" : C.M;
    const b = a + (now - a0) / steps;
    c.beginPath(); c.moveTo(x, y); c.arc(x, y, length + 8, Math.min(a, b) - .01, Math.max(a, b) + .01); c.closePath(); c.fill();
  }
  c.restore();
  drawSword(c, x, y, now, length);
}
// What is left in a weapon: a row of small magenta pips under the health bar.
export function drawAmmo(c, x, y, left, max, px = PX) {
  const w = max * 3 + 1;
  box(c, Math.round(x - w * px / 2), y, w * px, 4 * px, "#0a080c");
  for (let i = 0; i < max; i++) box(c, Math.round(x - w * px / 2) + (1 + i * 3) * px, y + px, 2 * px, 2 * px, i < left ? "#ffffff" : "#57535f");
}

// After picking up the sword: a pixel J key over the head, pressing itself down,
// with HOLD above it, until the player first holds J. (x, y) is the top of the head.
export function drawHoldHint(c, x, y, t, px = PX) {
  const down = Math.floor(t * 2.5) % 2;               // the key goes down and up
  const kw = 11, kh = 10, X = Math.round(x - kw * px / 2), Y = Math.round(y - (kh + 4) * px);
  // the key: dark base, white cap (lower when pressed), a magenta J
  box(c, X - px, Y + px, (kw + 2) * px, (kh + 1) * px, "#0a080c");
  box(c, X, Y + 2 * px, kw * px, (kh - 1) * px, "#57535f");
  box(c, X, Y + down * 2 * px, kw * px, (kh - 2) * px, "#ffffff");
  paint(c, ["..MMM", "...M.", "...M.", "M..M.", ".MM.."], X + 3 * px, Y + (down * 2 + 1) * px, px);
  // HOLD above it, white with a magenta outline
  const text = "HOLD", tw = FONT_GLYPH.width(text), TX = Math.round(x - tw * px / 2), TY = Y - 8 * px;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) FONT_GLYPH.draw(c, text, TX + dx * px, TY + dy * px, px, C.M);
  FONT_GLYPH.draw(c, text, TX, TY, px, "#ffffff");
}

// The full-screen notice when something drops: a slanted black band right across the
// screen (white edges, a magenta stripe), big pixel letters, the item's icon on the left
// and a bouncing down arrow on the right. It slides in from the left, holds, slides out
// to the right. `age` 0..1 over about 1.8 s.
export function drawDropNotice(c, w, h, kind, age, px = 4) {
  if (age < 0 || age >= 1) return;
  const slide = age < .15 ? -(1 - age / .15) : age > .85 ? (age - .85) / .15 : 0;
  const ox = Math.round(slide * w * 1.1), bandH = 17 * px, cy = Math.round(h * .42), lean = 6 * px;
  c.save(); c.translate(ox, 0);
  const band = (inset, color) => {
    c.fillStyle = color; c.beginPath();
    c.moveTo(-lean, cy - bandH / 2 + inset + lean / 2); c.lineTo(w + lean, cy - bandH / 2 + inset - lean / 2);
    c.lineTo(w + lean, cy + bandH / 2 - inset - lean / 2); c.lineTo(-lean, cy + bandH / 2 - inset + lean / 2); c.closePath(); c.fill();
  };
  band(-2 * px, "#ffffff"); band(0, "#0a080c");
  c.fillStyle = C.M; c.fillRect(0, Math.round(cy + bandH / 2 - 4 * px), w, px);
  const text = kind === "potion" ? "POTION DROP!" : "WEAPON DROP!", tw = FONT_GLYPH.width(text);
  const rows = ITEM_SPRITES[kind], iw = rows[0].length * 3, gap = 8 * px;
  const total = iw + gap + tw * px + gap + 9 * 3, X = Math.round(w / 2 - total / 2), TY = Math.round(cy - 5 * px / 2 - px);
  paint(c, rows, X, Math.round(cy - rows.length * 3 / 2 - px), 3, EXTRA);
  FONT_GLYPH.draw(c, text, X + iw + gap + px, TY + px, px, C.M);
  FONT_GLYPH.draw(c, text, X + iw + gap, TY, px, "#ffffff");
  const bounce = Math.round(Math.abs(Math.sin(age * 18)) * 3) * 3;
  paint(c, DOWN, X + iw + gap + tw * px + gap, Math.round(cy - DOWN.length * 3 / 2 - px + bounce), 3);
  c.restore();
}
