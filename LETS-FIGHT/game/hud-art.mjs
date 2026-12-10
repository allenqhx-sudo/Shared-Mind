// The player status: a red heart, an "HP" tag and a bar of six
// cells (red when full, grey when lost); under it, a heart per life and the bombs left. Drawn in sprite
// pixels; `px` is the size of one sprite pixel on screen.
import {ORIGINAL} from "./hero.mjs";
import {BOMB} from "./bomb-art.mjs";

export const HP_CELLS = 6;
const LIVES = 3;
// Pure red for health: body, dark lower edge, light upper edge, pale flash.
const C = {...ORIGINAL, M: "#e8212b", m: "#a3121b", q: "#ff8f87", P: "#ffc9c4", e: "#9a96a3", f: "#c9c6cf", h: "#6c6874"};

const HEART = [
  ".KKK...KKK.",
  "KMMMK.KMMMK",
  "KMwPMKMMMMK",
  "KMPMMMMMMMK",
  "KMMMMMMMMmK",
  ".KMMMMMMmK.",
  "..KMMMMmK..",
  "...KMMmK...",
  "....KmK....",
  ".....K.....",
];
const WHITE_HEART = HEART.map(r => r.replace(/[MmP]/g, "w"));
const LOST_HEART = HEART.map(r => r.replace(/M/g, "e").replace(/[wP]/g, "f").replace(/m/g, "h"));
const LIFE = [
  ".KK.KK.",
  "KMwKMMK",
  "KMMMMmK",
  ".KMMmK.",
  "..KmK..",
  "...K...",
].map(r => r);
const WHITE_LIFE = LIFE.map(r => r.replace(/[Mm]/g, "w"));
const LOST_LIFE = LIFE.map(r => r.replace(/M/g, "e").replace(/w/g, "f").replace(/m/g, "h"));
const LETTERS = {
  H: ["w.w", "w.w", "www", "w.w", "w.w"],
  P: ["ww.", "w.w", "ww.", "w..", "w.."],
};

function paint(c, rows, pal, x0, y0, px) {
  rows.forEach((r, y) => {
    for (let x = 0; x < r.length; x++) if (r[x] !== ".") { c.fillStyle = pal[r[x]]; c.fillRect((x0 + x) * px, (y0 + y) * px, px, px); }
  });
}
function rect(c, color, x, y, w, h, px) { c.fillStyle = color; c.fillRect(x * px, y * px, w * px, h * px); }

// The "HP" tag: white letters on a black plate (red letters once knocked out).
function tag(c, x, y, px, out) {
  rect(c, C.K, x, y, 11, 9, px);
  const pal = {w: out ? C.M : C.w};
  paint(c, LETTERS.H, pal, x + 2, y + 2, px);
  paint(c, LETTERS.P, pal, x + 6, y + 2, px);
}

// The bar: six cells with a light top edge and a dark bottom edge, black dividers,
// and a slanted right end. `hp` is how many cells are full; `flash` lights the
// cells just lost.
export function drawHpBar(c, x, y, hp, px = 3, {lost = 0, flash = false} = {}) {
  const cell = 8, h = 6, w = HP_CELLS * cell + 1;
  rect(c, C.K, x, y, w + 2, h + 2, px);
  rect(c, C.K, x + w + 2, y + 1, 1, h, px);
  for (let i = 0; i < HP_CELLS; i++) {
    const full = i < hp, flashing = flash && !full && i < hp + lost;
    const [top, body, low] = flashing ? [C.w, C.q, C.P] : full ? [C.q, C.M, C.m] : [C.f, C.e, C.h];
    const cx = x + 1 + i * cell;
    rect(c, top, cx, y + 1, cell - 1, 1, px);
    rect(c, body, cx, y + 2, cell - 1, h - 3, px);
    rect(c, low, cx, y + h - 1, cell - 1, 1, px);
    if (full && !flashing) rect(c, C.w, cx + 1, y + 2, 2, 1, px);   // a glint on each full cell
  }
  // The slanted end: one pixel cut from the bottom right corner.
  c.clearRect((x + w + 2) * px, (y + h) * px, px, px);
  return w + 3;
}

// The whole panel: heart, HP tag over the bar, then life hearts and bombs.
// Motion (all optional, in seconds): `time` drives the idle heartbeat (faster when
// low) and a glint that sweeps the full cells; `hitAge` is the time since the last
// hit (the panel shakes, the heart flashes white, lost cells blink); `lifeAge` is
// the time since a life was lost (that heart blinks).
export function hudSize(px = 3) { return {width: 66 * px, height: 28 * px}; }
export function drawHud(c, {hp = HP_CELLS, lives = LIVES, bombs = 5, lost = 0, flash = false, out = false,
  time = null, hitAge = Infinity, lifeAge = Infinity} = {}, px = 3) {
  const knocked = out || hp <= 0, moving = time !== null;
  c.save();
  // Shake: a quick side-to-side jolt that dies away over a third of a second.
  const jolt = hitAge < 0.35 ? Math.round(Math.sin(hitAge * 70) * 2.4 * (1 - hitAge / 0.35)) : 0;
  const nudge = hitAge < 0.35 ? Math.round(Math.cos(hitAge * 55) * 1 * (1 - hitAge / 0.35)) : 0;
  c.translate((1 + jolt) * px, (1 + nudge) * px);
  // Heartbeat: a two-beat thump; faster when two cells or fewer are left.
  const period = hp <= 2 ? 0.6 : 1.3, beat = moving && !knocked ? (time % period) / period : 1;
  const lift = beat < 0.08 ? 1 : beat > 0.16 && beat < 0.22 ? 1 : 0;
  const heart = knocked ? LOST_HEART : hitAge < 0.12 ? WHITE_HEART : HEART;
  paint(c, heart, C, 0, 4 - lift, px);
  tag(c, 12, 0, px, knocked);
  const blink = flash || (hitAge < 0.36 && Math.floor(hitAge / 0.09) % 2 === 0);
  drawHpBar(c, 9, 9, Math.max(0, hp), px, {lost, flash: blink});
  // The glint: every 2.6 s a bright column runs across the full cells.
  if (moving && hp > 0) {
    const g = (time % 2.6) / 0.55;
    if (g < 1) {
      const x = 10 + Math.floor(g * hp * 8);
      if ((x - 10) % 8 < 7) { c.fillStyle = C.w; c.fillRect(x * px, 10 * px, px, 2 * px); c.fillStyle = C.q; c.fillRect(x * px, 12 * px, px, 2 * px); }
    }
  }
  // Lives: one small heart per life; the ones already lost are grey; the one just lost blinks.
  const fresh = lifeAge < 0.9 && Math.floor(lifeAge / 0.15) % 2 === 0;
  for (let i = 0; i < LIVES; i++) paint(c, i < lives ? LIFE : i === lives && fresh ? WHITE_LIFE : LOST_LIFE, C, 10 + i * 10, 19, px);
  // Bombs: the grenade icon and a count.
  const bx = 42;
  paint(c, BOMB, ORIGINAL, bx, 18, px);   // the real grenade, magenta core and all
  const digit = DIGITS[Math.max(0, Math.min(9, bombs))];
  for (const [rows, x, y] of [[["w.w", ".w.", "w.w"], bx + 10, 21], [digit, bx + 14, 19]]) {
    paint(c, rows, {w: C.K}, x + 1, y + 1, px);   // a hard shadow so it reads on any page
    paint(c, rows, {w: C.w}, x, y, px);
  }
  c.restore();
}

const DIGITS = [
  ["www", "w.w", "w.w", "w.w", "www"], [".w.", "ww.", ".w.", ".w.", "www"], ["www", "..w", "www", "w..", "www"],
  ["www", "..w", ".ww", "..w", "www"], ["w.w", "w.w", "www", "..w", "..w"], ["www", "w..", "www", "..w", "www"],
  ["www", "w..", "www", "w.w", "www"], ["www", "..w", "..w", ".w.", ".w."], ["www", "w.w", "www", "w.w", "www"],
  ["www", "w.w", "www", "..w", "www"],
];

// The small bar over a player's head: six cells, 3 by 2 sprite pixels each.
export function drawMiniHp(c, x, y, hp, px = 2) {
  const w = HP_CELLS * 4 + 1;
  c.fillStyle = C.K; c.fillRect(Math.round(x - w * px / 2), y, w * px, 4 * px);
  for (let i = 0; i < HP_CELLS; i++) {
    c.fillStyle = i < hp ? C.M : C.e;
    c.fillRect(Math.round(x - w * px / 2) + (1 + i * 4) * px, y + px, 3 * px, 2 * px);
  }
}
