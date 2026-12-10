// Design draft for the new drops: two weapons, the bomb upgrade and the health potion.
// Animated scenes drawn with the game's own art (hero, health bar, blasts, craters).
import {FRAMES, GUN_AT, GUN, ORIGINAL, withGun} from "../game/hero.mjs";
import {drawMiniHp} from "../game/hud-art.mjs";
import {drawBlast, drawBomb, drawCraterShade, drawCraterFlames} from "../game/bomb-art.mjs";
import {craterPoints} from "../game/crater-shape.mjs";
import {RAY_GUN, BALL_GUN, GUN_LIFT, MUZZLE_OF, PX, paint, drawRay, drawBigBall, drawRing, drawSmallBall, drawPop,
  drawDrop, drawDropArrow, drawGuideArrow, drawOffscreen, drawLevelUp, drawItem, drawFloat,
  trenchPoints, fanPoints, tracePts, drawCutShade, drawCutWall, drawCutFlames, drawSword, drawSwing, drawAmmo, drawHoldHint, drawDropNotice, SWORD_BASE} from "../game/weapons-art.mjs";

const GUNS = {pistol: GUN, ray: RAY_GUN, ball: BALL_GUN};
const fixed = new URLSearchParams(location.search).get("t");
function heroRows(pose, kind = "pistol") {
  const at = GUN_AT[pose];
  if (!at || kind === "none") return FRAMES[pose];
  return withGun(FRAMES[pose], kind === "pistol" ? at : {x: at.x, y: at.y - GUN_LIFT}, GUNS[kind]);
}
function feetX(rows) { const xs = [...rows.at(-1)].flatMap((c, i) => c === "." ? [] : [i]); return Math.round((Math.min(...xs) + Math.max(...xs) + 1) / 2); }
const NOPE = {save() {}, translate() {}, scale() {}, restore() {}, fillRect() {}};
// Draws the hero with its feet at (x, y). Returns the muzzle and the top of its head.
function hero(c, x, y, {pose = "idle", kind = "pistol", face = 1, px = PX, flash = false, cloak} = {}) {
  const base = FRAMES[pose], rows = heroRows(pose, kind), fx = feetX(rows), h = rows.length;
  const pal = cloak ? {...ORIGINAL, R: cloak[0], r: cloak[1]} : ORIGINAL;
  c.save(); c.translate(Math.round(x), Math.round(y)); c.scale(face, 1);
  paint(c, flash ? rows.map(r => r.replace(/[^.]/g, "Y")) : rows, -fx * px, -h * px, px, pal);
  c.restore();
  // the head: the middle of the top few rows of the body itself
  const top = base.findIndex(r => /[^.]/.test(r)), cols = base.slice(top, top + 6).flatMap(r => [...r].flatMap((ch, i) => ch === "." ? [] : [i]));
  const headX = x + face * ((Math.min(...cols) + Math.max(...cols) + 1) / 2 - fx) * px, headY = y + (top - h) * px;
  const at = GUN_AT[pose], m = MUZZLE_OF[kind];
  const muzzle = at && m ? {x: x + face * (at.x + m.x - fx) * px, y: y + (at.y - GUN_LIFT + m.y - h) * px} : {x: x + face * 24, y: y - 20};
  const hand = at ? {handX: x + face * (at.x + 4 - fx) * px, handY: y + (at.y + 4 - h) * px} : {handX: x, handY: y - 20};
  return {...muzzle, headX, headY, ...hand};
}

// ---- the page: paper, lines of text, platforms with moss; holes like the bomb's ------
function backdrop(c, x, y, w, h) {
  c.fillStyle = "#1e1820"; c.fillRect(x, y, w, h);
  c.fillStyle = "#2c2430";
  for (let j = Math.floor(y / 12) * 12; j < y + h; j += 12) for (let i = Math.floor(x / 24) * 24 + ((j / 12) % 2) * 12; i < x + w; i += 24) c.fillRect(i, j, 20, 9);
}
function page(c, w, h, {edge = null} = {}) {
  c.fillStyle = "#f5f2ea"; c.fillRect(0, 0, edge ?? w, h);
  c.fillStyle = "#d9d4c8";
  for (let y = 18; y < h; y += 14) for (let x = 16; x < (edge ?? w) - 16;) {
    const len = 30 + ((x * 7 + y * 3) % 70); c.fillRect(x, y, Math.min(len, (edge ?? w) - 16 - x), 4); x += len + 8;
  }
  if (edge != null) backdrop(c, edge, 0, w - edge, h);
}
// Craters are cut out of the page, then shaded and set alight exactly as the bomb's are.
function holes(c, craters, t) {
  for (const cr of craters) {
    c.save(); c.beginPath(); craterPoints(cr).forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); c.clip();
    backdrop(c, cr.x - cr.r * 1.3, cr.y - cr.r * 1.3, cr.r * 2.6, cr.r * 2.6); c.restore();
  }
  for (const cr of craters) drawCraterShade(c, cr, craters);
  for (const cr of craters) drawCraterFlames(c, cr, t - cr.born, t, false, craters);
}
// A straight or fan-shaped cut, in the crater's style.
function cut(c, pts, t, born) {
  drawCutShade(c, pts);
  c.save(); tracePts(c, pts); c.clip(); backdrop(c, -10, -10, 2000, 2000); c.restore();
  drawCutWall(c, pts);
  drawCutFlames(c, pts, t - born, t);
}
function platform(c, x, y, w) {
  c.fillStyle = "#3b3a44"; c.fillRect(x, y, w, 8);
  c.fillStyle = "#4f9a3e"; c.fillRect(x, y - 4, w, 4);
  c.fillStyle = "#7fcf5a"; for (let i = x; i < x + w; i += 6) c.fillRect(i, y - 6 + ((i / 6) % 2) * 2, 4, 2);
}
function label(c, text, x, y, color = "#0a080c") { c.font = "600 12px Inter, system-ui, sans-serif"; c.fillStyle = color; c.fillText(text, x, y); }
// The cooldown: a little bar under the feet that fills back up.
function cooldown(c, x, y, k) {
  if (k >= 1 || k < 0) return;
  c.fillStyle = "#0a080c"; c.fillRect(Math.round(x - 14), y + 4, 28, 6);
  c.fillStyle = "#ffffff"; c.fillRect(Math.round(x - 12), y + 6, Math.round(24 * k / 2) * 2, 2);
}

// ---- 1. everything that can drop -----------------------------------------------------
function items(c, w, h) {
  c.fillStyle = "#1c1820"; c.fillRect(0, 0, w, h);
  const list = [["手枪（现有）", "gun"], ["射线枪", "ray"], ["弹球炮", "ball"], ["炸弹（现有）", "oldbomb"], ["升级炸弹", "bomb"], ["血瓶", "potion"], ["光剑", "sword"]];
  list.forEach(([name, kind], i) => {
    const cx = w * (i + .5) / list.length, px = 4;
    if (kind === "gun") paint(c, GUN, Math.round(cx - 27), 52, px);
    else if (kind === "oldbomb") { c.save(); c.translate(Math.round(cx), 68); c.scale(2.5, 2.5); drawBomb(c, 0, 0, 0); c.restore(); }
    else { const cols = {ray: RAY_GUN[0].length, ball: BALL_GUN[0].length, bomb: 8, potion: 9, sword: 19}[kind]; drawItem(c, kind, Math.round(cx - cols * px / 2), kind === "potion" ? 36 : 46, px); }
    c.font = "600 12px Inter, sans-serif"; c.fillStyle = "#f4f2f6"; c.fillText(name, cx - c.measureText(name).width / 2, h - 16);
  });
}

// ---- 2. the ray: thick, lingers, kicks back, burns one straight line through the page --
function rayScene(c, w, h, t) {
  const loop = t % 4, fireAt = .5, fired = loop > fireAt, age = (loop - fireAt) / 1;
  const floor = h - 40, tx = w - 200, edge = w - 50;
  const back = fired ? Math.min(1, (loop - fireAt) / .12) : 0;   // one step back
  const sx = 120 - back * 14;
  page(c, w, h, {edge});
  platform(c, 30, floor, edge - 40);
  const aim = hero(NOPE, sx, floor - 6, {pose: "shoot", kind: "ray"});
  // the cut: one straight trench from the muzzle right through to the page's edge
  if (fired) cut(c, trenchPoints(aim.x + 18, edge + 10, Math.round(aim.y), 12), t, fixed ? -9 : t - (loop - fireAt));
  const m = hero(c, sx, floor - 6, {pose: fired && loop < 1.8 ? "shoot" : "idle", kind: "ray"});
  const hit = fired && age < .7;
  const tg = hero(c, tx, floor - 6, {face: -1, flash: hit && Math.floor(loop * 20) % 2 === 0, cloak: ["#2a5aa8", "#1c3c78"]});
  // the beam goes on through everyone, to the far edge of the map
  if (fired && age < 1) drawRay(c, m.x, m.y, w - m.x, 1, age, 3);
  drawMiniHp(c, tx, tg.headY - 14, fired ? 4 : 6, 2);
  if (fired) drawFloat(c, "-2", tx, tg.headY - 24, (loop - fireAt) / 1.4, ORIGINAL.M);
  const me = hero(NOPE, sx, floor - 6, {});
  drawMiniHp(c, me.headX, me.headY - 18, 6, 2); drawAmmo(c, me.headX, me.headY - 9, fired ? 4 : 5, 5);
  cooldown(c, sx, floor - 6, fired ? (loop - fireAt) / 2 : 1);
  if (fired && loop - fireAt < 2) label(c, "冷却 2 秒", sx - 26, floor + 30);
  label(c, "网页边缘", edge + 4, 18, "#f4f2f6");
}

// ---- 3. the ball: a bomb's blast where it hits the edge, small balls that sting ------
const SPLIT = 9;
function ballScene(c, w, h, t) {
  const edge = w - 60, loop = t % 5;
  const plats = [[30, h - 40, edge - 40], [130, h - 120, 170], [340, h - 180, 150]];
  const hitAt = 1.35, ey = h - 92, since = loop - hitAt;
  page(c, w, h, {edge});
  for (const [x, y, pw] of plats) platform(c, x, y, pw);
  holes(c, since > 0 ? [{x: edge - 4, y: ey, r: 40, born: fixed ? -9 : t - since}] : [], t);
  const m = hero(c, 90, h - 46, {pose: loop < .6 ? "shoot" : "idle", kind: "ball"});
  // a second player on the middle platform, for the small balls to hit
  const tx = 240, ty = h - 126;
  let stung = null;
  if (loop < hitAt) {
    const k = loop / hitAt, bx = m.x + (edge - 14 - m.x) * k, by = m.y + (ey - m.y) * k;
    for (let i = 1; i <= 3; i++) drawRing(c, bx - i * 16, by - (ey - m.y) / (edge - m.x) * i * 16, 4 - i, i % 2 ? ORIGINAL.M : "#ff7cc0");
    drawBigBall(c, bx, by, loop);
  } else {
    if (since < .6) drawBlast(c, edge, ey, 1 - since / .6, 4, 90);
    const walls = {left: 0, right: edge, top: 0, bottom: h};
    for (let i = 0; i < SPLIT; i++) {
      const a = Math.PI * (.55 + .9 * i / (SPLIT - 1)) + (i % 2 ? .08 : -.05), v = 260 + (i * 37) % 90;
      let x = edge - 8, y = ey, dx = Math.cos(a) * v, dy = Math.sin(a) * v, bounced = false, end = null;
      const dt = 1 / 120;
      for (let s = 0; s < since; s += dt) {
        const nx = x + dx * dt, ny = y + dy * dt;
        if (Math.abs(nx - tx) < 10 && ny > ty - 40 && ny < ty) { end = {x: nx, y: ny, s, hit: true}; break; }
        let wall = null;
        if (nx < walls.left + 4 || nx > walls.right - 4) wall = "x";
        if (ny < walls.top + 4 || ny > walls.bottom - 4) wall = "y";
        for (const [px0, py, pw] of plats) if (nx > px0 && nx < px0 + pw && ((y <= py - 6 && ny > py - 6) || (y >= py + 8 && ny < py + 8))) wall = "y";
        if (wall) { if (bounced) { end = {x, y, s}; break; } bounced = true; if (wall === "x") dx = -dx; else dy = -dy; continue; }
        x = nx; y = ny;
      }
      if (!end) drawSmallBall(c, x, y);
      else {
        if (since - end.s < .25) drawPop(c, end.x, end.y, (since - end.s) / .25);
        if (end.hit && (stung == null || end.s < stung)) stung = end.s;
      }
    }
  }
  const flash = stung != null && since - stung < .3 && Math.floor(since * 20) % 2 === 0;
  const tg = hero(c, tx, ty, {face: -1, flash, cloak: ["#2a8a5a", "#1c5c3c"]});
  drawMiniHp(c, tx, tg.headY - 14, stung != null ? 5 : 6, 2);
  if (stung != null) drawFloat(c, "-1", tx, tg.headY - 24, (since - stung) / 1.2, ORIGINAL.M);
  const me = hero(NOPE, 90, h - 46, {});
  drawMiniHp(c, me.headX, me.headY - 18, 6, 2); drawAmmo(c, me.headX, me.headY - 9, loop > .3 ? 4 : 5, 5);
  cooldown(c, 90, h - 46, loop / 3);
  label(c, "网页边缘", edge + 6, 18, "#f4f2f6");
}

// ---- 4. drops: a different one each time; arrows lead the way; walk over to take it --
const KINDS = ["ray", "ball", "bomb", "potion", "sword"];
function dropScene(c, w, h, t) {
  page(c, w, h);
  const plats = [[30, 120, 230], [240, 210, 170], [30, 300, w - 60]];
  for (const [x, y, pw] of plats) platform(c, x, y, pw);
  const loop = t % 7.5, kind = KINDS[Math.floor(t / 7.5) % KINDS.length], landX = w - 130, landY = 300;
  const fallEnd = 1.1;
  let gy = landY;
  if (loop < fallEnd) {
    const k = loop / fallEnd; gy = -30 + (landY + 30) * k * k;
    c.fillStyle = "rgba(255,255,255,.9)"; for (let i = 1; i < 5; i++) c.fillRect(landX - 6 + (i % 2) * 8, gy - 30 - i * 14, 2, 10);
  }
  const path = [[60, 120], [250, 120], [275, 210], [395, 210], [418, 300], [landX - 6, 300]], walkStart = 1.6, speed = 170;
  let hx = path[0][0], hy = path[0][1], moving = false;
  if (loop > walkStart) {
    let d = (loop - walkStart) * speed;
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1], [bx, by] = path[i], seg = Math.hypot(bx - ax, by - ay);
      if (d <= seg) { hx = ax + (bx - ax) * d / seg; hy = ay + (by - ay) * d / seg; moving = true; break; }
      d -= seg; hx = bx; hy = by;
    }
  }
  const pickedAt = walkStart + path.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - path[i][0], p[1] - path[i][1]), 0) / speed;
  const picked = loop >= pickedAt;
  if (!picked) {
    if (loop >= fallEnd) { drawDrop(c, landX, landY - 6, kind, loop); drawDropArrow(c, landX, landY - 44, loop); }
    else drawItem(c, kind, landX - 12, gy - 20);
  }
  // for the ray, the player already holds one with 2 shots left: picking another fills it to 5
  const holding = kind === "ray" ? "ray" : "pistol";
  const gun = picked && (kind === "ray" || kind === "ball") ? kind : holding;
  const me = hero(c, hx, hy - 6, {pose: moving && !picked ? "run" : "idle", kind: gun});
  if (picked && kind === "sword") drawSword(c, me.handX, me.handY, -.5, SWORD_BASE);
  drawMiniHp(c, me.headX, me.headY - 12, kind === "potion" && picked ? 6 : kind === "potion" ? 4 : 6, 2);
  if (gun === "ray" || gun === "ball") drawAmmo(c, me.headX, me.headY - 3, kind === "ray" && !picked ? 2 : 5, 5);
  if (picked && kind === "sword") drawAmmo(c, me.headX, me.headY - 3, 3, 3);
  if (!picked && loop >= fallEnd) drawGuideArrow(c, hx, hy - 30, Math.atan2(landY - hy, landX - hx), loop);
  if (picked && kind === "potion") drawFloat(c, "+3", me.headX, me.headY - 22, (loop - pickedAt) / 1.4, "#6ee39e");
  else if (picked && kind === "sword" && loop - pickedAt > 1.6) drawHoldHint(c, me.headX, me.headY - 8, loop);
  else if (picked) drawLevelUp(c, me.headX, me.headY - 12, (loop - pickedAt) / 1.6);
  label(c, {ray: "射线枪（手里已有一把只剩 2 发：再捡一把，刷新成满 5 发）", ball: "弹球炮（5 发）", bomb: "升级炸弹（这条命剩下的炸弹全部升级）",
    potion: "血瓶（回 3 格血）", sword: "光剑（劈 3 次）"}[kind], 16, 22);
}

// ---- 5. off screen: the guide is pinned to the edge of the screen, with the distance --
function offScene(c, w, h, t) {
  c.fillStyle = "#1c1820"; c.fillRect(0, 0, w, h);
  const sw = 380, sh = h - 30, sx = 10, sy = 20;
  c.save(); c.beginPath(); c.rect(sx, sy, sw, sh); c.clip(); c.translate(sx, sy);
  page(c, sw, sh); platform(c, 20, 120, 200); platform(c, 160, 190, 200);
  const me = hero(c, 90, 114, {});
  drawMiniHp(c, me.headX, me.headY - 12, 6, 2);
  drawOffscreen(c, sw / 2 + 40, sh - 40, Math.PI / 2 + .25, "ball", 38, t);
  c.restore();
  c.strokeStyle = "#ffffff"; c.lineWidth = 3; c.strokeRect(sx, sy, sw, sh);
  label(c, "玩家的画面：武器掉到了网页下面", sx, 14, "#f4f2f6");
  const mx = sw + 60, mw = w - mx - 20, mh = h - 30, my = 20;
  c.fillStyle = "#f5f2ea"; c.fillRect(mx, my, mw, mh);
  c.fillStyle = "#d9d4c8"; for (let y = my + 6; y < my + mh; y += 6) c.fillRect(mx + 6, y, mw - 12 - ((y * 7) % 30), 2);
  c.strokeStyle = ORIGINAL.M; c.setLineDash([4, 4]); c.lineWidth = 2; c.strokeRect(mx + 2, my + 2, mw - 4, mh * .22);
  c.setLineDash([]);
  const wx = mx + mw * .62, wy = my + mh * .86;
  c.fillStyle = ORIGINAL.M; c.fillRect(wx - 4, wy - 4, 8, 8);
  c.strokeStyle = "#0a080c"; c.beginPath(); c.moveTo(mx + mw * .4, my + mh * .2); c.lineTo(wx, wy); c.stroke();
  label(c, "整张网页", mx, 14, "#f4f2f6");
  c.font = "600 11px Inter, sans-serif"; c.fillStyle = ORIGINAL.M; c.fillText("画面", mx + 6, my + 16); c.fillText("武器", wx + 8, wy + 4);
}

// ---- 6. the upgraded bomb: it goes off, bounces, goes off, bounces, goes off ---------
function megaScene(c, w, h, t) {
  const loop = t % 5.2, floor = h - 40;
  page(c, w, h);
  const hops = [[110, floor - 40, 260, floor - 10, .7], [260, floor - 10, 380, floor - 10, .55], [380, floor - 10, 470, floor - 10, .45]];
  let tt = .4, pos = null;
  const craters = [], blasts = [];
  hops.forEach(([x0, y0, x1, y1, dur], i) => {
    const start = tt; tt += dur;
    if (loop >= start && loop < tt) {
      const k = (loop - start) / dur, peak = i === 0 ? 70 : 60 - i * 14;
      pos = {x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k - Math.sin(k * Math.PI) * peak};
    }
    if (loop >= tt) { craters.push({x: x1, y: y1 + 4, r: 38 - i * 2, born: fixed ? -9 : t - (loop - tt)}); blasts.push([x1, y1, loop - tt, i]); }
    tt += .12;
  });
  platform(c, 30, floor, w - 60);
  holes(c, craters, t);
  hero(c, 90, floor - 6, {pose: loop < .5 ? "shoot" : "idle"});
  if (pos) drawItem(c, "bomb", Math.round(pos.x - 8), Math.round(pos.y - 8));
  for (const [x, y, s, i] of blasts) if (s < .6) drawBlast(c, x, y, 1 - s / .6, 7 + i, 80);
  for (const [x, y, s, i] of blasts) if (s < 1.2) drawFloat(c, String(i + 1), x, y - 60, s / 1.2, ORIGINAL.M, 3);
}

// ---- the light sword: hold J to grow it, let go to keep it, press J to swing a fan ----
const SWING_FROM = -1.95, SWING_TO = .55;
function swordScene(c, w, h, t) {
  const loop = t % 7, floor = h - 40, sx = 150;
  const growFrom = .5, growTo = 3.2, release = 3.2, swingAt = 4, swingDur = .24;
  const grow = Math.min(1, Math.max(0, (loop - growFrom) / (growTo - growFrom)));
  const length = loop < swingAt + swingDur ? SWORD_BASE + grow * 112 : SWORD_BASE;
  page(c, w, h);
  platform(c, 30, floor, w - 60);
  const probe = hero(NOPE, sx, floor - 6, {pose: "shoot", kind: "none"});
  const swung = loop >= swingAt, k = (loop - swingAt) / swingDur;
  const reach = SWORD_BASE + 112 + 10;
  if (swung) cut(c, fanPoints(probe.handX, probe.handY, reach, SWING_FROM, SWING_FROM + (SWING_TO - SWING_FROM) * Math.min(1, k)), t, fixed ? -9 : t - (loop - swingAt));
  const me = hero(c, sx, floor - 6, {pose: "shoot", kind: "none"});
  const tx = sx + 110;
  const hit = swung && loop - swingAt < .5;
  const tg = hero(c, tx, floor - 6, {face: -1, flash: hit && Math.floor(loop * 20) % 2 === 0, cloak: ["#2a5aa8", "#1c3c78"]});
  drawMiniHp(c, tx, tg.headY - 14, swung ? 3 : 6, 2);
  if (swung) drawFloat(c, "-3", tx, tg.headY - 24, (loop - swingAt) / 1.4, ORIGINAL.M);
  if (swung && k < 1.6) drawSwing(c, me.handX, me.handY, SWING_FROM, SWING_TO, k, reach - 10);
  else drawSword(c, me.handX, me.handY, swung ? -.5 : 0, swung ? SWORD_BASE : length);
  drawMiniHp(c, me.headX, me.headY - 18, 6, 2); drawAmmo(c, me.headX, me.headY - 9, swung ? 2 : 3, 3);
  // until J is first held, the HOLD J hint stays over the head
  if (loop < growFrom) drawHoldHint(c, me.headX, me.headY - 18, loop);
  // the key and what it is doing
  const key = loop >= growFrom && loop < release ? "按住 J：剑慢慢变长" : loop >= release && loop < swingAt ? "松开 J：保留这个长度" : swung && loop < swingAt + 1.5 ? "再按 J：扇形劈砍" : "";
  if (key) { c.fillStyle = "#0a080c"; c.fillRect(16, 12, 30, 26); c.fillStyle = loop < release || swung && loop < swingAt + .3 ? ORIGINAL.M : "#ffffff"; c.fillRect(19, 15, 24, 20);
    c.font = "800 15px Inter, sans-serif"; c.fillStyle = "#0a080c"; c.fillText("J", 27, 31); label(c, key, 54, 30); }
}
function swordStopScene(c, w, h, t) {
  const loop = t % 4, floor = h - 36, sx = 110;
  const hitAt = 2.0, hit = loop >= hitAt;
  const length = hit ? SWORD_BASE : SWORD_BASE + Math.max(0, Math.min(1, (loop - .3) / 2.7)) * 112;
  page(c, w, h); platform(c, 20, floor, w - 40);
  const flash = hit && loop - hitAt < .3 && Math.floor(loop * 20) % 2 === 0;
  const me = hero(c, sx, floor - 6, {pose: "shoot", kind: "none", flash});
  drawSword(c, me.handX, me.handY, 0, Math.max(SWORD_BASE, length));
  // a shot coming in from the right
  if (loop > 1.5 && loop < hitAt) { const bx = w - 20 - (w - 20 - (sx + 10)) * (loop - 1.5) / .5; c.fillStyle = ORIGINAL.M; c.fillRect(bx, me.handY - 6, 14, 4); }
  if (hit && loop - hitAt < 1.5) { drawFloat(c, "-1", me.headX, me.headY - 14, (loop - hitAt) / 1.2, ORIGINAL.M); label(c, "被打中：蓄力中断，剑缩回原长", 16, 24); }
  else if (!hit) label(c, "按住 J 蓄力中……", 16, 24);
}

// ---- the full-screen notice when something drops ------------------------------------
function noticeScene(c, w, h, t) {
  const loop = t % 6, kind = loop < 3 ? "ray" : "potion", age = (loop % 3) / 1.8;
  page(c, w, h);
  const plats = [[30, 110, 230], [240, 190, 170], [30, h - 30, w - 60]];
  for (const [x, y, pw] of plats) platform(c, x, y, pw);
  const me = hero(c, 90, 104, {});
  drawMiniHp(c, me.headX, me.headY - 12, 6, 2);
  // the item falling while the notice shows
  const k = Math.min(1, (loop % 3) / 1.4), gy = -30 + (h - 36 + 30) * k * k, gx = w - 130;
  if (k < 1) drawItem(c, kind, gx - 12, gy - 20); else { drawDrop(c, gx, h - 36, kind, t); drawDropArrow(c, gx, h - 74, t); }
  drawDropNotice(c, w, h, kind, age, 3);
}

// ---- 7. the potion: three cells back --------------------------------------------------
function potionScene(c, w, h, t) {
  const loop = t % 3.6, floor = h - 36;
  page(c, w, h); platform(c, 20, floor, w - 40);
  const px = 220, start = .4, hx = Math.min(px - 4, 70 + Math.max(0, loop - start) * 140), picked = hx >= px - 4;
  const pickedAt = start + (px - 4 - 70) / 140;
  if (!picked) { drawDrop(c, px, floor - 6, "potion", loop); drawDropArrow(c, px, floor - 44, loop); }
  const me = hero(c, hx, floor - 6, {pose: picked ? "idle" : "run"});
  drawMiniHp(c, me.headX, me.headY - 12, picked ? 5 : 2, 2);
  if (picked) drawFloat(c, "+3", me.headX, me.headY - 22, (loop - pickedAt) / 1.4, "#6ee39e");
}

// ---- 8. LEVEL UP at twice the size: small, right over the head ------------------------
function levelScene(c, w, h, t) {
  c.fillStyle = "#1c1820"; c.fillRect(0, 0, w, h);
  const age = (t % 2.4) / 1.8;
  const me = hero(c, w / 2, h - 16, {kind: "ray", px: 4});
  drawLevelUp(c, me.headX, me.headY, Math.min(.69, age), 4);
}

const scenes = {items, notice: noticeScene, sword: swordScene, swordstop: swordStopScene, ray: rayScene, ball: ballScene, drop: dropScene, off: offScene, mega: megaScene, potion: potionScene, level: levelScene};
const canvases = [...document.querySelectorAll("canvas[data-scene]")];
function frame(now) {
  const t = fixed ? +fixed : now / 1000;
  for (const cv of canvases) {
    const c = cv.getContext("2d"); c.imageSmoothingEnabled = false;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height);
    scenes[cv.dataset.scene](c, cv.width, cv.height, t);
  }
  if (!fixed) requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
