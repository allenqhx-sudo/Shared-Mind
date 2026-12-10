// Things that drop from the sky: weapons (ray gun, ball gun, light sword, bomb
// upgrade) and health potions. Weapons and potions are counted apart: each kind
// of drop is on the field at most once. The first ones come 20 s after a round
// (or the warm-up) starts; after that, the next one comes 20 s after the last one
// is gone (taken, or left for 30 s). Each lands a short run away from the players:
// far enough that someone has to go and get it, never across the whole page.
import {landingY} from "./terrain.mjs";

export const FIRST_DROP_MS = 20000, DROP_LIFE_MS = 30000, REFILL_MS = 20000;
// How far from the nearest player a drop should land (world pixels).
export const NEAR = 260, FAR = 640, IDEAL = 420;
export const WEAPON_KINDS = ["ray", "ball", "sword", "bomb"];
export const DROP_NOTICE = 1.8;
const GRAVITY = 1080, FALL_MAX = 900, HALF = 8;
// A repeatable random number from the room's serial, the same on every host.
export const rnd = n => { const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return v - Math.floor(v); };
export const dropClass = kind => kind === "potion" ? "potion" : "weapon";

export function resetDrops(r) {
  r.drops = [];
  r.nextDrop = {weapon: r.time + FIRST_DROP_MS, potion: r.time + FIRST_DROP_MS};
}

// Picks a random platform, then a spot on it, and starts the item high above it.
export function spawnDrop(r, cls, platforms, height) {
  const kinds = cls === "potion" ? ["potion"] : WEAPON_KINDS;
  const seed = (r.serial || 0) + (r.round || 0) * 101 + (cls === "potion" ? 7 : 3);
  const kind = kinds[Math.floor(rnd(seed) * kinds.length) % kinds.length];
  const choices = platforms.filter(t => t.w >= 40 && t.y > 30 && t.y < height - 10);
  if (!choices.length) return null;
  // spots across every platform, scored by how far the nearest player would have to go
  const players = Object.values(r.people || {}).filter(p => p.lives > 0 && !(p.koTime > 0));
  const spots = [];
  for (const t of choices) for (let x = t.x + 20; x <= t.x + t.w - 20; x += 60) {
    const y = landingY(platforms, x, t.y - 1, t.y + 2, HALF);
    if (!Number.isFinite(y)) continue;
    // the way there: sideways at walking pace, and climbing costs more than dropping
    const run = players.length ? Math.min(...players.map(p => Math.abs(p.x - x) + Math.max(0, p.y - y) * 1.8 + Math.max(0, y - p.y) * .6)) : IDEAL;
    spots.push({x, y, run});
  }
  if (!spots.length) return null;
  const good = spots.filter(p => p.run >= NEAR && p.run <= FAR);
  const pool = good.length ? good : [...spots].sort((a, b) => Math.abs(a.run - IDEAL) - Math.abs(b.run - IDEAL)).slice(0, 6);
  const spot = pool[Math.floor(rnd(seed + 1) * pool.length) % pool.length];
  const tile = {y: spot.y}, x = Math.round(spot.x + (rnd(seed + 2) - .5) * 30);
  // it falls from high above, through anything over the chosen spot, onto that spot
  const drop = {id: ++r.serial, kind, x, y: Math.max(-40, tile.y - 420), ty: tile.y, vy: 0, landed: false, until: 0};
  r.drops.push(drop);
  r.bursts.push({id: ++r.serial, kind: "drop", item: kind, x, y: tile.y, life: DROP_NOTICE});
  return drop;
}

// One physics step for every drop: fall, land, lose footing when the page under it
// is blown away, expire, and refill what is missing.
// A drop is gone (taken, expired or fallen off the page): the next of its kind
// comes 20 s from now.
export function dropGone(r, d) {
  r.drops = r.drops.filter(x => x !== d);
  r.nextDrop[dropClass(d.kind)] = r.time + REFILL_MS;
}
export function stepDrops(r, dt, platforms, height) {
  if (!r.drops || !r.nextDrop) resetDrops(r);
  for (const d of [...r.drops]) {
    if (d.landed && !Number.isFinite(landingY(platforms, d.x, d.y, d.y + .2, HALF))) d.landed = false;
    if (!d.landed) {
      d.vy = Math.min(FALL_MAX, d.vy + GRAVITY * dt);
      const next = d.y + d.vy * dt;
      const floor = Number.isFinite(d.ty) && next < d.ty - 2 ? Infinity : landingY(platforms, d.x, Math.max(d.y, (d.ty ?? -Infinity) - 2), next, HALF);
      if (Number.isFinite(floor)) { d.y = floor; d.vy = 0; d.landed = true; if (!d.until) d.until = r.time + DROP_LIFE_MS; }
      else d.y = next;
      if (d.y > height + 40) { dropGone(r, d); continue; }
    }
    if (d.until && r.time >= d.until) dropGone(r, d);
  }
  for (const cls of ["weapon", "potion"])
    if (r.time >= r.nextDrop[cls] && !r.drops.some(d => dropClass(d.kind) === cls)) spawnDrop(r, cls, platforms, height);
}

// Whether a player standing at (x, y) touches the drop.
export const touchesDrop = (p, d) => Math.abs(p.x - d.x) < 22 && p.y >= d.y - 40 && p.y <= d.y + 24;
