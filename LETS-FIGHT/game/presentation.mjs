// Client-only visuals. Physics, inventory, damage and terrain always come from a room snapshot.
import {layout,stepPlayer,STEP,worldHeight,characterPress,grenadeLaunch,pistolLaunch,SHOT_COOLDOWN,BOMB_COOLDOWN,stepGrenade,GRENADE_FUSE,knockoutPose,KO_DURATION,DAMAGE_LIMIT} from "./arena.mjs";

import {confirmedHorizon} from "./prediction.mjs";
const MAX_LEAD = 0.54;
const PROJECTILES = ["shots", "bombs"];

function shotPosition(entity, seconds) {
  return {x:entity.x+entity.v*seconds,y:entity.y};
}

function inKnockout(actor) {
  return actor?.koTime>0 || actor?.damage===DAMAGE_LIMIT;
}

function projectGrenade(bomb, seconds, surface, snapshot) {
  let flight = {...bomb,status:"flying"};
  const height = worldHeight(snapshot.map);
  for (let remaining=seconds; remaining>0.00001; remaining-=STEP) {
    const point = stepGrenade(flight,Math.min(STEP,remaining),surface,height);
    Object.assign(flight,point);
    if (point.status!=="flying") break;
  }
  return flight;
}

function sameLife(before, after) {
  return before && after && before.lives === after.lives &&
    inKnockout(before)===inKnockout(after) && after.spawn === before.spawn && (after.shield || 0) - (before.shield || 0) < 0.5 &&
    (after.spawn != null || Math.hypot(after.x - before.x, after.y - before.y) < 220);
}

export function createPresentation() {
  let state, received, interval, anchors, pending, seen, ready, held, boundary, lastAmmo;
  let lastAck, feedbackWindow, minimumOffset, transit, platforms;
  let leadWindow, actionWindow;
  const flips = new Map();
  const launches = new Map();
  function reset() {
    state = null;
    received = 0;
    interval = 75;
    leadWindow = MAX_LEAD*1000;
    actionWindow = 500;
    anchors = {};
    pending = { shots: [], bombs: [] };
    seen = { shot: 0, bomb: 0 };
    ready = { shots: 0, bombs: 0 };
    held = false;
    boundary = null;
    lastAmmo = null;
    lastAck = 0;
    feedbackWindow = 400;
    minimumOffset = Infinity;
    transit = 0;
    platforms = [];
    flips.clear();launches.clear();
  }
  reset();

  function playerPosition(entity, seconds, surface) {
    const knowsForce=Number.isFinite(entity.force);
    const heading=knowsForce ? entity.heading||0 : 0;
    const keys={left:heading<0,right:heading>0};
    const actor={gun:0,shield:0,bombWait:0,drop:0,dx:0,dy:0,...entity,counters:{}};
    // Use the room step for blast acceleration, damping and the crater surface.
    // Older snapshots have only a measured horizontal velocity to project.
    for(let remaining=seconds;remaining>.00001;remaining-=STEP){
      if(!knowsForce)actor.force=entity.dx||0;
      const x=actor.x,y=actor.y;
      stepPlayer(actor,keys,surface);
      if(remaining<STEP){
        actor.x=x+(actor.x-x)*remaining/STEP;
        actor.y=y+(actor.y-y)*remaining/STEP;
      }
    }
    return {x:actor.x,y:actor.y,ground:actor.ground,dx:actor.dx,dy:actor.dy};
  }

  function position(entity, kind, at) {
    if (state.phase === "result") return {...entity};
    const age = Math.max(0, at - received);
    const from = anchors[kind]?.get(entity.id);
    const lead = Math.min(leadWindow, age + transit) / 1000;
    if (kind === "players" && inKnockout(entity)) {
      return {...entity,...knockoutPose(entity,lead),knockout:true,ground:false,flipTime:0};
    }
    const remainder = Math.max(0, 1 - age / interval);
    if (kind === "bombs") {
      // Horizontal speed changes on each bounce. The remaining fuse identifies
      // the same instant on both the local throw and its confirmed trajectory.
      if(from?.status==="detonated")return {...entity,status:"detonated",fuse:0};
      const bombLead=Math.min(GRENADE_FUSE,(age+transit)/1000);
      let origin=entity,seconds=bombLead;
      if(from && Number.isFinite(from.fuse) && Number.isFinite(entity.fuse) && remainder>0){
        const previousLead=entity.fuse-from.fuse;
        seconds=Math.max(previousLead,bombLead+(previousLead-transit/1000)*remainder);
        if(seconds<0){origin=from;seconds-=previousLead;}
      }
      const {x,y,vx,vy,fuse,rolling,status}=projectGrenade(origin,seconds,platforms,state);
      return {...entity,x,y,vx,vy,fuse,rolling,status};
    }
    const to = kind === "shots" ? shotPosition(entity,lead) : playerPosition(entity,lead,platforms);
    if (!from) return { ...entity, ...to };
    let x = to.x + (from.x - from.targetX) * remainder;
    if (kind === "shots" && (x - from.x) * Math.sign(entity.v) < 0) x = from.x;
    return { ...entity, ...to, x, y: to.y + (from.y - from.targetY) * remainder };
  }

  function turnPose(actor, at, remaining) {
    const previous = flips.get(actor.id), sequence = actor.flipSeq || 0;
    if (!actor.lives || actor.knockout || state.phase === "result") return { ...actor, flipTime: 0 };
    if (remaining > 0 && !actor.ground && (!previous || sequence > previous.sequence)) {
      flips.set(actor.id, { sequence, direction: actor.flipDir || actor.face, end: at + remaining * 1000 });
    }
    const turn = flips.get(actor.id);
    if (!turn) return { ...actor, flipTime: 0 };
    // The pre-jump packet can say "grounded" and arrive after our local flip
    // started. Only a landing that belongs to this jump can cancel the turn.
    if (actor.ground && sequence >= turn.sequence) turn.end = Math.min(at, turn.end);
    return { ...actor, flipTime: Math.max(0, (turn.end - at) / 1000), flipDir: turn.direction };
  }

  function accept(next, at) {
    if (!next) return;
    const sameMap=next.map?.id===state?.map?.id && next.map?.scene?.version===state?.map?.scene?.version &&
      worldHeight(next.map)===worldHeight(state?.map);
    if (state && sameMap && next.myId === state.myId && next.time < state.time) return;
    const me = next.players.find(p => p.id === next.myId);
    const priorMe = state?.players.find(p => p.id === state.myId);
    const cut = !state || !sameMap || state.myId !== next.myId || state.round !== next.round || state.phase !== next.phase;
    const nextAnchors = {};
    if (!sameMap || next.myId!==state?.myId || next.round!==state?.round) launches.clear();
    for (const [id,cue] of launches) {
      if (at-cue.received>1600&&!next.bursts.some(e=>e.id===id)) launches.delete(id);
    }
    for (const e of next.bursts) {
      if (e.kind!=="knockout" || launches.has(e.id)) continue;
      const target=next.players.find(p=>p.id===e.actor);
      // A single slow packet can contain both launch and respawn. Replay only
      // a fading likeness at the recorded origin; the actual new life stays put.
      launches.set(e.id,{event:e,received:at,missed:!(target?.koTime>0),color:target?.color});
    }
    if (cut) {
      flips.clear();
      minimumOffset = Infinity;
    }
    const offset = at - next.time;
    minimumOffset = Math.min(minimumOffset, offset);
    const nextTransit = Math.min(200, Math.max(0, offset - minimumOffset));
    const nextPlatforms = layout(next);
    if (cut || !sameLife(priorMe, me)) {
      pending = { shots: [], bombs: [] };
      ready = { shots: 0, bombs: 0 };
      boundary = at;
      held = false;
      lastAmmo = me?.grenades;
    }
    // Same-tick roster updates may carry a new member or seat color. Do not
    // restart the smoothing clock for duplicate state reads.
    if (state && !cut && state.time === next.time) {
      state = next;
      platforms = nextPlatforms;
      return;
    }
    if (!cut) {
      for (const kind of ["players", ...PROJECTILES]) {
        const old = new Map(state[kind].map(entity => [entity.id, entity]));
        const starts = new Map();
        for (const entity of next[kind]) {
          const before = old.get(entity.id);
          if (before && (kind !== "players" || sameLife(before, entity))) {
            // A confirmed hit can add a whole frame of motion at once. Blending
            // back to the pre-blast body would partially undo that impulse.
            if(kind==="players" && entity.force && (entity.damage||0)>(before.damage||0))continue;
            const previous = position(before,kind,at);
            if (kind!=="bombs" || previous.status!=="out") starts.set(entity.id,previous);
          } else if (kind === "players") {
            flips.delete(entity.id);
          } else if (kind !== "players" && entity.owner === next.myId && pending[kind].length) {
            // The owner's authoritative object replaces the one drawn at button-down.
            const preview = pending[kind].shift();
            if (at - preview.at <= preview.duration) {
              const age=Math.max(0,at-preview.at)/1000;
              const previous=kind==="shots"?shotPosition(preview,age):projectGrenade(preview,age,platforms,state);
              if (kind!=="bombs" || previous.status!=="out") starts.set(entity.id,previous);
            }
          }
        }
        for (const entity of next[kind]) {
          const anchor = starts.get(entity.id);
          if (!anchor || kind==="bombs" || kind==="players" && inKnockout(entity)) continue;
          const seconds = Math.min(nextTransit/1000,MAX_LEAD);
          const target = kind==="shots"?shotPosition(entity,seconds):playerPosition(entity,seconds,nextPlatforms);
          if (kind === "players" && platforms !== nextPlatforms) anchor.y = target.y;
          anchor.targetX = target.x;
          anchor.targetY = target.y;
        }
        nextAnchors[kind] = starts;
      }
      // Older hosts may omit bomb ownership. The inventory change still confirms the throw.
      if (lastAmmo != null && me?.grenades < lastAmmo && next.bombs.some(b => b.owner == null)) {
        pending.bombs.splice(0, lastAmmo - me.grenades);
      }
      interval = Math.max(30, Math.min(400, Math.max(next.time - state.time, (at - received) * 0.85)));
    }
    if (me) {
      if (me.clientAt > lastAck && me.clientAt <= at) {
        lastAck = me.clientAt;
        feedbackWindow = Math.max(165, Math.min(500, Math.max(interval * 1.5, (at - lastAck) * 1.3 + 40)));
      }
      for (const [kind, action, cooldown] of [["shots", "shot", "gun"], ["bombs", "bomb", "bombWait"]]) {
        // Even a shot that hit on its first tick is acknowledged by the action counter.
        pending[kind] = pending[kind].filter(p => !p.press || p.press > (me.counters?.[action] || 0));
        if (me[cooldown] > 0 && !pending[kind].length)
          ready[kind] = Math.max(ready[kind], at + me[cooldown] * 1000);
      }
    }
    state = next;
    platforms = nextPlatforms;
    transit = nextTransit;
    for (const id of flips.keys())
      if (!next.players.some(p => p.id === id)) flips.delete(id);
    anchors = nextAnchors;
    received = at;
    leadWindow = MAX_LEAD*1000;
    actionWindow = 500;
    lastAmmo = me?.grenades;
  }

  function sample(at, predictedLocal, keys = {}) {
    if (!state) return null;
    const frame = { ...state };
    let me;
    frame.players = state.players.map(p => {
      const receivedRemaining = (p.flipTime || 0) - (Math.max(0, at - received) + transit) / 1000;
      if (p.id !== state.myId)
        return turnPose(position(p, "players", at), at, receivedRemaining);
      me = p;
      // A stale movement prediction cannot pull a launched actor back to the
      // page. Both observers draw the same flight until the host confirms a life.
      if (inKnockout(p)) return position(p,"players",at);
      if (predictedLocal && !inKnockout(predictedLocal) && p.lives && state.phase !== "result") {
        me = { ...p };
        for (const k of ["x", "y", "dx", "dy", "face", "ground", "flipTime", "flipDir", "flipSeq"])
          if (predictedLocal[k] !== undefined) me[k] = predictedLocal[k];
      }
      return turnPose(me, at, predictedLocal?.flipTime ?? receivedRemaining);
    });

    const shot = keys.shot || 0, bomb = keys.bomb || 0;
    const newAction = boundary == null || keys.clientAt >= boundary;
    const shotPressed = newAction && characterPress(keys,"shot",seen.shot);
    const bombPressed = newAction && characterPress(keys,"bomb",seen.bomb);
    if (shotPressed) held = true;
    if (!keys.fire || inKnockout(me) || !me?.lives) held = false;
    seen = { shot, bomb };
    boundary = null;
    pending.shots = pending.shots.filter(p => at-p.at < 700);
    pending.bombs = pending.bombs.filter(p => at-p.at < p.duration);
    // The local throw stays visible through its fuse if the first acknowledgment
    // is late. A predicted detonation never produces a blast or changes terrain.
    if (me?.lives && !inKnockout(me) && state.phase !== "result" && at - received < actionWindow) {
      // a dropped weapon (ray gun, ball gun, sword) fires nothing the pistol would
      if (!me.weapon && (shotPressed || held) && at >= ready.shots && (!shotPressed || shot > (me.counters?.shot || 0))) {
        pending.shots.push({at,press:shotPressed?shot:null,duration:feedbackWindow,owner:me.id,...pistolLaunch(me)});
        ready.shots = at + Math.ceil(SHOT_COOLDOWN/STEP)*STEP*1000;
      }
      if (bombPressed && bomb > (me.counters?.bomb || 0) && me.grenades > pending.bombs.length && at >= ready.bombs) {
        pending.bombs.push({at,press:bomb,duration:GRENADE_FUSE*1000,...grenadeLaunch(me)});
        ready.bombs = at + BOMB_COOLDOWN*1000;
      }
    }
    frame.shots=state.shots.map(p=>position(p,"shots",at));
    frame.bombs=state.bombs.map(p=>position(p,"bombs",at)).filter(p=>!p.status || p.status==="flying");
    for (const p of pending.shots) {
      if (at-p.at<p.duration) frame.shots.push({...p,...shotPosition(p,(at-p.at)/1000)});
    }
    for (const p of pending.bombs) {
      if (at-p.at>=p.duration) continue;
      const flight=projectGrenade(p,(at-p.at)/1000,platforms,state);
      if (flight.status==="flying") frame.bombs.push(flight);
    }
    const age = Math.max(0, (at - received) / 1000);
    frame.launchEchoes=[];
    for (const cue of launches.values()) {
      const elapsed=Math.max(0,(at-cue.received)/1000);
      if (!cue.missed || elapsed>=.24) continue;
      const pose=knockoutPose({...cue.event,koTime:KO_DURATION},elapsed);
      frame.launchEchoes.push({...pose,actor:cue.event.actor,color:cue.color,opacity:.45*(1-elapsed/.24)});
    }
    frame.bursts = state.bursts.map(e => {
      const cue=launches.get(e.id);
      const life=cue?Math.min(e.life-age,1-(at-cue.received)/1000):e.life-age;
      return {...e,life};
    }).filter(e=>e.life>0);
    return frame;
  }
  function link(at,connected){
    if(!state)return;
    const age=Math.max(0,at-received);
    leadWindow=connected?confirmedHorizon(age+transit,leadWindow):Math.min(age+transit,leadWindow);
    actionWindow=connected?confirmedHorizon(age,actionWindow):0;
  }
  return { accept, sample, reset, link };
}
