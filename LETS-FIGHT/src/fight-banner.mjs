// The FIGHT! banner that opens a fight, as pixel art: the creator's design
// (src/fight-art.mjs) animated in four beats on its own pixel grid. It slams in,
// burns (the black flame behind it stretches and sways, embers rise), shakes,
// then burns away pixel by pixel. renderFightFrame writes one frame into an RGBA buffer.

export const SLAM = 260, BURN_END = 1500, FIGHT_TOTAL = 2350;
export const PAD_X = 14, PAD_TOP = 40, PAD_BOTTOM = 10;
export const frameSize = art => ({w: art.w + PAD_X * 2, h: art.h + PAD_TOP + PAD_BOTTOM});

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = k => 1 - (1 - k) ** 3;
// A small repeatable random generator, so every frame and client agree.
function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
const FIRE = [[255, 226, 92], [255, 150, 36], [240, 70, 30], [150, 24, 20]];
const isOrange = (d, i) => d[i + 3] > 0 && d[i] > 190 && d[i + 1] > 60 && d[i + 2] < 110;

// Reads the art once: its pixels, the top of the band in each column, the flame
// layer and where it meets the band, and a noise field (smooth blobs, biased left
// to right) that decides when each pixel burns away.
export function prepareArt(w, h, data, flame = null) {
  const band = new Int16Array(w).fill(-1);
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (isOrange(data, (y * w + x) * 4)) { band[x] = y; break; }
  const r = rng(91), g = 10, gw = Math.ceil(w / g) + 2, gh = Math.ceil(h / g) + 2;
  const grid = Array.from({length: gw * gh}, r), at = (x, y) => grid[y * gw + x], smooth = k => k * k * (3 - 2 * k);
  const burn = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = x / g, gy = y / g, ix = Math.floor(gx), iy = Math.floor(gy), fx = smooth(gx - ix), fy = smooth(gy - iy);
    const n = (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
    burn[y * w + x] = n * .5 + (x / w) * .5;
  }
  let fx0 = w, fx1 = -1, fy0 = h;
  if (flame) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (flame[(y * w + x) * 4 + 3]) { fx0 = Math.min(fx0, x); fx1 = Math.max(fx1, x); fy0 = Math.min(fy0, y); }
  // where the flame stands on the band in each column (the nearest band top where there is none)
  const anchor = new Int16Array(w);
  for (let x = 0; x < w; x++) {
    let y = band[x];
    for (let d = 1; y < 0 && d < w; d++) y = Math.max(band[Math.max(0, x - d)], band[Math.min(w - 1, x + d)]);
    anchor[x] = Math.max(0, y);
  }
  return {w, h, data, band, burn, flame, anchor, box: flame && fx1 >= 0 ? {x0: fx0, x1: fx1, y0: fy0} : null};
}

// The black flame moves on its own: it stretches up and down from where it stands
// on the band, and sways side to side, more towards its tips. Whole pixels only.
function drawFlame(art, put, ox, oy, t, k, gone) {
  const {w, flame, box, anchor} = art;
  if (!box) return;
  const stretch = 1 + (.1 * Math.sin(t / 120) + .05 * Math.sin(t / 53 + 1)) * k;
  const lean = Math.sin(t / 210) * 2 * k;
  for (let x = box.x0 - 8; x <= box.x1 + 8; x++) {
    const base = anchor[Math.max(0, Math.min(w - 1, x))];
    for (let y = Math.max(0, box.y0 - 12); y <= base; y++) {
      const up = base - y, sy = Math.round(base - up / stretch), reach = Math.min(1, up / 40);
      const sx = Math.round(x - (Math.sin(t / 85 + sy * .22) * 2.6 + lean) * reach * k);
      if (sx < 0 || sx >= w || sy < 0) continue;
      const i = (sy * w + sx) * 4;
      if (flame[i + 3] && !gone(x, y)) put(ox + x, oy + y, [flame[i], flame[i + 1], flame[i + 2]]);
    }
  }
}

export function renderFightFrame(out, art, t) {
  const {w: W, h: Hh} = frameSize(art), {w, h, data, band, burn} = art;
  out.fill(0);
  if (t < 0 || t >= FIGHT_TOTAL) return null;
  const put = (x, y, c) => {
    if (x < 0 || y < 0 || x >= W || y >= Hh) return;
    const i = (y * W + x) * 4; out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; out[i + 3] = 255;
  };
  // the shake, in whole pixels: hard on impact, then a light tremble while it burns
  const hit = clamp(1 - (t - SLAM) / 460), r = rng(Math.floor(t / 40) + 3);
  const amp = t >= SLAM ? 7 * hit * hit + (t < BURN_END ? 1 : 0) : 0;
  const ox = PAD_X + Math.round((r() - .5) * 2 * amp), oy = PAD_TOP + Math.round((r() - .5) * 2 * amp);
  const lit = ease(clamp((t - SLAM + 60) / 380)), dying = t > BURN_END;
  const flash = t >= SLAM && t < SLAM + 140 ? .55 * (1 - (t - SLAM) / 140) : 0;
  const p = dying ? (t - BURN_END) / (FIGHT_TOTAL - BURN_END - 80) * 1.2 - .05 : -1;
  const burnAt = (x, y) => burn[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];
  // the black flame behind, then the band and letters over it
  drawFlame(art, put, ox, oy, t, lit, (x, y) => burnAt(x, y) < p);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const si = (y * w + x) * 4;
    if (data[si + 3] === 0) continue;
    const v = burn[y * w + x];
    if (v < p) continue;
    let c = [data[si], data[si + 1], data[si + 2]];
    if (v < p + .03) c = FIRE[0];
    else if (v < p + .07) c = FIRE[1];
    else if (flash) c = c.map(n => n + (255 - n) * flash);
    put(ox + x, oy + y, c);
  }
  // embers: single pixels rising from the band, or from the burning edge as it goes
  const e = rng(7);
  for (let i = 0; i < 90; i++) {
    const born = SLAM + e() * 1900, life = 450 + e() * 650, k = (t - born) / life;
    const col = Math.floor(e() * w), drift = (e() - .35) * 26, rise = 18 + e() * 34, big = e() > .75, lift = e();
    if (k <= 0 || k >= 1) continue;
    let x = col, y = band[col] >= 0 ? band[col] : h * .6;
    if (born > BURN_END) { x = clamp((born - BURN_END) / (FIGHT_TOTAL - BURN_END)) * w * 1.1; y = h * (.3 + lift * .5); }
    const c = FIRE[Math.min(3, Math.floor(k * 4))], px = ox + Math.round(x + drift * k), py = oy + Math.round(y - rise * ease(k));
    put(px, py, c);
    if (big) { put(px + 1, py, c); put(px, py + 1, c); put(px + 1, py + 1, c); }
  }
  // where the art sits in the frame this time (the shake), and how far it has burned
  return {ox, oy, burned: p};
}

// The lines at both ends carried on to the edges of the screen: runs of art pixels,
// in frame coordinates, from the art's ends out to frame columns `from` and `to`.
// Each side burns away with the end of the banner it leaves from.
export function lineRuns(lines, art, at, from, to) {
  const runs = [], {left, right, thick} = lines;
  if (at.burned < .02) for (let x = -1; x >= from - at.ox; x--) runs.push([at.ox + x, at.oy + Math.round(left.y + left.slope * (x - left.x)), thick]);
  if (at.burned < .92) for (let x = right.x + 1; x <= to - at.ox; x++) runs.push([at.ox + x, at.oy + Math.round(right.y + right.slope * (x - right.x)), thick]);
  return runs;
}

// The whole-banner scale: it slams in from twice the size, then grows a touch as it burns away.
export function bannerScale(t) {
  const k = clamp(t / SLAM);
  return k < 1 ? 2 - ease(k) : 1 + clamp((t - BURN_END) / 850) * .06;
}

// Which banner a new frame of the game calls for, compared with the frame before:
// FIGHT! when someone else has joined and the countdown turns into a round (never
// on just entering a room), K.O. when the round is won, and KNOCK OFF when any
// player loses a life during a fight. The last life of a round shows K.O. only.
export function bannerCue(before, scene) {
  if (!before || !scene) return null;
  if (before.phase === "countdown" && scene.phase === "fight") return "fight";
  if (scene.phase === "result" && before.phase !== "result") return "ko";
  if (scene.phase === "fight" && before.phase === "fight")
    for (const p of scene.players || []) {
      const was = before.players?.find(q => q.id === p.id);
      if (was && p.lives < was.lives) return "knock";
    }
  return null;
}
