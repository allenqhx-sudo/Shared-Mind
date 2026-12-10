// Which sounds a frame of the game calls for, worked out by comparing it with the
// frame before: new shots and bombs, hits, blasts and knockouts, the local player's
// jumps, landings, hurts and respawns, and the round's countdown, start and end.
// Each cue carries a level from 0 to 1, quieter the further it is from you.

const HEAR = 900;
export function createSoundDirector() {
  let seen = new Set(), last = null, primed = false;
  const level = (me, x, y, mine) => {
    if (mine || !me || x === undefined) return 1;
    return Math.max(0.12, 1 - Math.hypot(x - me.x, (y - me.y) * 1.3) / HEAR);
  };
  return {
    reset() { seen = new Set(); last = null; primed = false; },
    update(scene) {
      const cues = [];
      if (!scene) return cues;
      const me = scene.players?.find(p => p.id === scene.myId);
      const add = (name, x, y, mine) => cues.push({name, level: level(me, x, y, mine)});
      const once = key => { if (seen.has(key)) return false; seen.add(key); return true; };
      // shots and bombs: your own are known by the action that fired them, so a
      // predicted shot and the server's copy of it sound once
      for (const [list, name] of [[scene.shots, "shoot"], [scene.bombs, "throw"]]) for (const s of list || []) {
        const mine = s.owner === scene.myId;
        const key = name + (mine && s.actionSeq !== undefined ? ":a" + s.actionSeq : ":" + s.id);
        if (once(key) && primed) add(name, s.x, s.y, mine);
      }
      // the dropped weapons: a ray, a big ball, a sword swing
      for (const [list, name] of [[scene.beams, "blast"], [scene.balls, "throw"], [scene.slashes, "shoot"]]) for (const w of list || []) {
        if (list === scene.balls && !w.big) continue;
        if (once("weapon:" + w.id) && primed) add(name, w.x, w.y, w.owner === scene.myId);
      }
      for (const b of scene.bursts || []) {
        if (!once("burst:" + b.id) || !primed) continue;
        if (b.kind === "drop") { add("go", 0, 0, true); continue; }
        if (b.kind === "pickup") { add(b.item === "potion" ? "respawn" : "pick", b.x, b.y, b.actor === scene.myId); continue; }
        if (b.kind === "blast") add("blast", b.x, b.y, false);
        else if (b.kind === "ink") add("hit", b.x, b.y, false);
        else if (b.kind === "knockout") add("knockout", me?.x, me?.y, b.actor === scene.myId);
      }
      if (last && primed) {
        const was = last.players?.find(p => p.id === scene.myId);
        if (me && was && me.lives > 0) {
          if ((me.flipSeq || 0) !== (was.flipSeq || 0) && me.flipSeq) add("doubleJump", 0, 0, true);
          else if (was.ground && !me.ground && me.dy < -100) add("jump", 0, 0, true);
          if (!was.ground && me.ground && !me.koTime) add("land", 0, 0, true);
          if ((me.damage || 0) > (was.damage || 0)) add("hurt", 0, 0, true);
          if (me.shield > 0 && !(was.shield > 0) && was.lives > 0) add("respawn", 0, 0, true);
        }
        if (scene.phase === "countdown") {
          const n = Math.ceil((scene.endAt - scene.time) / 1000), m = last.phase === "countdown" ? Math.ceil((last.endAt - last.time) / 1000) : null;
          if (n !== m && n > 0) add("beep", 0, 0, true);
        }
        if (scene.phase === "fight" && last.phase === "countdown") add("go", 0, 0, true);
        if (scene.phase === "result" && last.phase !== "result") add(scene.winner && scene.winner === scene.myId ? "win" : "lose", 0, 0, true);
      }
      // the first frame only learns what is already there
      primed = true;
      last = scene;
      if (seen.size > 4000) seen = new Set([...seen].slice(-2000));
      return cues;
    },
  };
}
