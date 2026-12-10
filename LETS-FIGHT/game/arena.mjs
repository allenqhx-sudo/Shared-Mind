import {assistSteps} from "./assist-steps.mjs";
import {intersects,terrainLayout,landingY,nearbySurfaces,sweepTerrain} from "./terrain.mjs";
import {resetDrops,stepDrops,touchesDrop,dropGone,rnd} from "./drops.mjs";
import {touches as cutTouches,sameCut} from "./cut-shape.mjs";
export {landingY} from "./terrain.mjs";
// Layout of the actual newspaper elements, in the edition's fixed CSS coordinates.
export const WIDTH = 1100, HEIGHT = 580;
export function worldHeight(map){
  return map?.scene?.version===2 ? Math.max(HEIGHT,map.scene.height) : HEIGHT;
}
export const colors = ["#db573c","#34846c","#497fc4","#b88617","#8660bc","#d978a7","#387e90","#76553f"];
export const tiles = [
  {id:"mast", x:325,y:154,w:450,h:70, art:"mast",title:"THE LATE EDITION", fixed:true},
  {id:"wire", x:75,y:266,w:327,h:84, art:"wire",title:"Midnight Frequencies", section:"Radio"},
  {id:"metro",x:700,y:266,w:324,h:84,art:"metro",title:"City After Dark",section:"Neighborhood"},
  {id:"desk", x:430,y:339,w:240,h:75,art:"desk",title:"Open Studio",section:"Arts"},
  {id:"west", x:102,y:437,w:211,h:37,art:"rail",title:"West Platform",fixed:true},
  {id:"east", x:788,y:437,w:211,h:37,art:"rail",title:"East Platform",fixed:true},
  {id:"press",x:258,y:511,w:584,h:37,art:"base",title:"The Lower Press",fixed:true}
];
export const STEP=1/40, CAP=8, GRACE=45000, LIVES=3;
export const FLIP_DURATION=.42, MAX_CATCHUP_MS=650, INPUT_FRESH_MS=480;
export const GRENADES_PER_LIFE=5, CRATER_RADIUS=85, BLAST_RADIUS=145;
// Health is six cells: a pistol hit takes one, a bomb three; losing all six knocks you out.
export const DAMAGE_LIMIT=6, PISTOL_DAMAGE=1, GRENADE_DAMAGE=3, KO_DURATION=.5;
const KO_GRAVITY=360, KO_MARGIN=100;
export const SHOT_COOLDOWN=.24, BOMB_COOLDOWN=.4, BOMB_GRAVITY=880, GRENADE_FUSE=.95;
export const PLAYER_FORCE_DECAY=.945;
// The weapons that drop from the sky (game/drops.mjs).
export const RAY_DAMAGE=2, RAY_COOLDOWN=2, RAY_HALF=12, RAY_SHOTS=5, RAY_RECOIL=520, BEAM_LIFE=1;
export const BALL_COOLDOWN=3, BALL_SHOTS=5, BALL_SPEED=430, BALL_SPLIT=9, SMALL_SPEED=320, SMALL_DAMAGE=1;
export const SWORD_SWINGS=3, SWORD_BASE=18, SWORD_GROWTH=112, SWORD_CHARGE=2.7, SLASH_LIFE=.3;
export const MEGA_BLASTS=3, MEGA_HOP_FUSE=.5, POTION_HEAL=3;
export const AMMO={ray:RAY_SHOTS,ball:BALL_SHOTS,sword:SWORD_SWINGS};
export const swordDamage=length=>length<60?1:length<110?2:3;
// The swing sweeps from above and behind the shoulder down to just below level in
// front: it only scrapes the ground ahead (never a pit you cannot walk out of),
// while everything above and in front inside the fan is cut away.
export const SWING_LOW=.2;
export function swingAngles(face){return face>0?[-1.95,SWING_LOW]:[Math.PI-SWING_LOW,Math.PI+1.95];}
export function swordHand(p){return {x:p.x+p.face*8,y:p.y-18};}

// Older clients used the same counters for mouse and character actions. Only
// the matching edge is obsolete. Later actions may still carry its old tag.
export function characterPress(keys,action,last){
  const count=keys[action];
  const pointerTag=action==="shot"?keys.aimShot:keys.aimBomb;
  return Number.isSafeInteger(count)&&count>last&&count!==pointerTag;
}
export function pistolLaunch(p){
  return {x:p.x+p.face*16,y:p.y-15,v:p.face*720,life:.85};
}
const GRENADE_HALF_W=4,GRENADE_HALF_H=5;
export function grenadeLaunch(p){
  return {owner:p.id,x:p.x+p.face*13,y:p.y-20,vx:p.face*320,vy:-240,fuse:GRENADE_FUSE};
}

// Like players, grenades pass narrow text ledges going up and land on the
// surviving top surface coming down. Only the fuse can trigger the blast.
export function stepGrenade(b,dt,platforms,height=HEIGHT){
  const fuse=Number.isFinite(b.fuse)?Math.max(0,b.fuse):GRENADE_FUSE;
  const travel=Math.min(dt,fuse);
  let vx=b.vx,vy=b.vy+BOMB_GRAVITY*travel;
  let x=b.x+vx*travel,y=b.y+vy*travel,rolling=false;
  if(vy>=0){
    const foot=b.y+GRENADE_HALF_H;
    const following=b.rolling&&Number.isFinite(landingY(platforms,b.x,foot,foot+.2,GRENADE_HALF_W));
    let floor=landingY(platforms,x,foot,y+GRENADE_HALF_H,GRENADE_HALF_W,following);
    if(following&&floor<foot-10){
      x=b.x;vx*=-.35;floor=landingY(platforms,x,foot,y+GRENADE_HALF_H,GRENADE_HALF_W);
    }
    if(Number.isFinite(floor)){
      y=floor-GRENADE_HALF_H;
      rolling=vy<=85;
      vy=rolling?0:-vy*.31;vx*=.78;
    }
  }
  const outside=Math.min(b.x,x)< -GRENADE_HALF_W||Math.max(b.x,x)>WIDTH+GRENADE_HALF_W||
    Math.max(b.y,y)>height+GRENADE_HALF_H;
  const remaining=fuse-travel<1e-8?0:fuse-travel;
  const status=outside?"out":remaining===0?"detonated":"flying";
  return {x,y,vx,vy,rolling,fuse:remaining,status,contactFraction:dt>0?travel/dt:0};
}
const spawnPoints=[[375,154],[725,154],[164,437],[930,437],[410,511],[690,511],[478,154],[619,154]];
export function emptyRoom(now,map=null){
  const r={time:now,phase:"lobby",round:1,endAt:0,winner:"",people:{},broken:[],craters:[],damagedGlyphs:[],shots:[],bombs:[],bursts:[],serial:0,
    balls:[],beams:[],slashes:[],...(map?{mapId:map.id,map}:{})};
  resetDrops(r);
  return r;
}

const spawnCache=new WeakMap();
const topSpawnCache=new WeakMap();
function pageSpawns(platforms,fullPage){
  const cache=fullPage?topSpawnCache:spawnCache;
  const cached=cache.get(platforms);
  if(cached)return cached;
  const candidates=[];
  let clearCount=0;
  // Whole pages can have hundreds of ledges. Keep all seats in the opening
  // section, moving down only if damage or headroom makes that section unusable.
  const ordered=fullPage?[...platforms].sort((a,b)=>a.y-b.y):platforms;
  let openingEnd=HEIGHT/2;
  for(const tile of ordered){
    if(fullPage&&tile.y>openingEnd&&clearCount>=CAP)break;
    // Sample the remaining material on each card, including the floors of craters.
    const inset=Math.min(16,tile.w*.15);
    const span=tile.w-2*inset;
    const steps=Math.max(CAP-1,Math.ceil(span/32));
    for(let i=0;i<=steps;i++){
      const x=tile.x+inset+span*i/steps;
      const y=landingY([tile],x,tile.y,tile.y+tile.h,9);
      if(Number.isFinite(y)){
        const clear=y>=38&&!nearbySurfaces(platforms,y-37,y).some(other=>other!==tile&&x+9>other.x&&x-9<other.x+other.w&&y-2>other.y&&y-37<other.y+other.h);
        if(clear){
          if(!clearCount)openingEnd=Math.max(openingEnd,y+128);
          clearCount++;
        }
        candidates.push({x,y,clear,distance:Infinity});
      }
    }
  }
  if(!candidates.length)return [];
  const points=[];
  // Start at the first card, then choose the furthest remaining position from
  // the assigned players. Works even with one broad article or eight narrow ones.
  const visible=candidates.filter(c=>c.clear);
  const playable=visible.length>=CAP?visible:candidates;
  let next=playable[0];
  for(let i=0;i<CAP;i++){
    points.push([next.x,next.y]);
    const last=next;
    let farthest=-1;
    for(const c of playable){
      c.distance=Math.min(c.distance,(c.x-last.x)**2+(c.y-last.y)**2);
      if(c.distance>farthest){next=c;farthest=c.distance;}
    }
  }
  cache.set(platforms,points);
  return points;
}

function respawn(r,p){
  p.spawn=(p.spawn||0)+1;
  const surface=layout(r);
  let point;
  if(!r.map){
    const [x,y]=spawnPoints[p.slot];
    if(Number.isFinite(landingY(surface,x,y,y+.2,9)))point=[x,y];
  }
  point??=pageSpawns(surface,r.map?.scene?.version===2)[p.slot];
  // The last support can disappear on any map. A new seat then starts aloft.
  const grounded=!!point;
  const [x,y]=point??[WIDTH/2+(p.slot-(CAP-1)/2)*32,48];Object.assign(p,{x,y,damage:0,koTime:0,heading:0,jumpStarted:false,flipTime:0,flipDir:1,flipSeq:0,dx:0,dy:0,force:0,face:x<550?1:-1,jumps:grounded?2:1,ground:grounded,drop:0,shield:1.25,gun:0,bombWait:0,grenades:GRENADES_PER_LIFE,
    mega:0,charging:false,charge:0,blade:0});
}
export function enter(r,id,color,seat,now){
  const current=r.people[id];
  if(current){if(current.seat!==seat){Object.assign(current,{seat,seq:-1,input:{},seen:now,counters:{},clientAt:0,inputWorldAt:0});} current.seen=now;current.color=color;return current;}
  const slots=Object.values(r.people).map(p=>p.slot);let slot=0;while(slots.includes(slot))slot++;
  if(slot>=CAP)return null;
  const p={id,slot,seat,color,seen:now,seq:-1,counters:{},input:{},lives:r.phase==="fight"||r.phase==="result"?0:LIVES};
  r.people[id]=p;respawn(r,p);return p;
}
// A fresh start: the page is whole again, nothing is flying, no one holds a new
// weapon, and the drops start over (the first ones 20 s from now).
function restore(r,phase){
  Object.assign(r,{phase,broken:[],craters:[],damagedGlyphs:[],shots:[],bombs:[],bursts:[],balls:[],beams:[],slashes:[],endAt:0,winner:""});
  resetDrops(r);
  for(const p of Object.values(r.people)){p.lives=LIVES;p.weapon=null;p.ammo=0;respawn(r,p);}
}
// Page platforms wear a mossy lip above their top edge (src/platform-skin.mjs):
// players and bombs stand on top of the moss, LIP_LIFT world pixels above the
// element itself, so the standing surface of each page tile is raised to match.
// The steps added between them (step-N) rise by the same amount, so every climb
// the route planner measured between tiles stays exactly as it was. Page maps also
// get assist steps (game/assist-steps.mjs) wherever a ledge has no comfortable way
// back up; they are worked out from the tiles, the same on the server and clients.
export const LIP_LIFT=12;
const standingCache=new WeakMap();
function standing(map){
  const list=map?.tiles??tiles;
  if(!map?.scene)return list;
  let raised=standingCache.get(list);
  if(!raised){
    raised=[...list,...assistSteps(list)].map(t=>/^(?:web|step|assist)-\d+$/.test(t.id)?{...t,y:t.y-LIP_LIFT,h:t.h+LIP_LIFT}:t);
    standingCache.set(list,raised);
  }
  return raised;
}
export function layout(r){return terrainLayout(standing(r.map),r);}
function notify(r,x,y,kind){
  r.bursts.push({id:++r.serial,x,y,kind,life:kind==="blast"?.45:.28});
}
// Use the same collision-free trajectory for physics, prediction and the short
// trail shown to clients that received the beginning of the knockout late.
export function knockoutPose(p,elapsed){
  const remaining=p.koTime||0,t=Math.max(0,Math.min(elapsed,remaining));
  return {x:p.x+p.dx*t,y:p.y+p.dy*t+KO_GRAVITY*t*t/2,dx:p.dx,dy:p.dy+KO_GRAVITY*t,
    koTime:remaining-t<1e-8?0:remaining-t};
}
function addDamage(r,p,amount,direction){
  p.charging=false;p.charge=0;
  p.damage=Math.min(DAMAGE_LIMIT,(p.damage||0)+amount);
  if(p.damage<DAMAGE_LIMIT)return;
  const edge=direction>0?WIDTH+KO_MARGIN:-KO_MARGIN;
  const speed=Math.max(1250,Math.abs(edge-p.x)/KO_DURATION);
  Object.assign(p,{koTime:KO_DURATION,dx:direction*speed,dy:-260,force:0,ground:false,
    heading:0,jumps:0,flipTime:0,jumpStarted:false});
  r.bursts.push({id:++r.serial,kind:"knockout",actor:p.id,at:r.time,
    x:p.x,y:p.y,dx:p.dx,dy:p.dy,life:1});
}
// Adds a hole to the page: a bomb crater, a ray's trench or a sword's fan.
function addCut(r,crater){
  const craters=r.craters||(r.craters=[]);
  const version=r.map?.scene?.version;
  // Both rendered page formats paint a continuous sheet behind their platforms.
  const onPage=version===1||version===2
    ? cutTouches({x:0,y:0,w:WIDTH,h:worldHeight(r.map)},crater)
    : layout(r).some(t=>cutTouches(t,crater));
  // Keep the original shapes, including small holes from earlier rooms.
  if(onPage&&!craters.some(c=>sameCut(c,crater)))r.craters.push(crater);
}
function blast(r,b,actors){
  notify(r,b.x,b.y,"blast");
  addCut(r,{x:b.x,y:b.y,r:CRATER_RADIUS});
  for(const actor of actors){
    const p=r.people[actor.id];
    if(p.lives<=0||p.shield>0||p.koTime>0)continue;
    const x=actor.fromX+(actor.x-actor.fromX)*b.contactFraction;
    const y=actor.fromY+(actor.y-actor.fromY)*b.contactFraction;
    const dx=x-b.x,dy=y-15-b.y,dist=Math.hypot(dx,dy);
    if(dist>=BLAST_RADIUS)continue;
    const power=1-.3*(dist/BLAST_RADIUS);
    const direction=Math.sign(dx)||-p.face;
    p.force=direction*Math.max(direction*p.force,1250*power);p.dy=-540*power;p.ground=false;
    addDamage(r,p,GRENADE_DAMAGE,direction);
  }
}
function act(r,p,input){
  const keys=input||{}; const counters=p.counters;
  const press=k=>(keys[k]||0)>(counters[k]||0);
  if(press("jump")&&p.jumps>0){
    if(!p.ground&&p.jumps===1&&p.jumpStarted){p.flipTime=FLIP_DURATION;p.flipDir=p.face;p.flipSeq=keys.jump;}
    p.jumpStarted=true;p.dy=-500;p.jumps--;p.ground=false;
  }
  if(press("down")&&p.ground){p.drop=.17;p.ground=false;p.y+=3;p.dy=60;}
  const shotPress=characterPress(keys,"shot",counters.shot||0);
  if(p.weapon==="sword")swordInput(r,p,keys,shotPress,press);
  else if((keys.fire||shotPress)&&p.gun<=0){
    if(p.weapon==="ray"&&p.ammo>0)fireRay(r,p);
    else if(p.weapon==="ball"&&p.ammo>0)fireBall(r,p);
    else{
      p.gun=SHOT_COOLDOWN;
      if(r)r.shots.push({id:++r.serial,owner:p.id,actionSeq:p.seq,...pistolLaunch(p)});
    }
  }
  if(characterPress(keys,"bomb",counters.bomb||0)&&p.grenades>0&&p.bombWait<=0){
    p.grenades--;p.bombWait=BOMB_COOLDOWN;
    const mega=p.mega>0;
    if(mega)p.mega--;
    if(r)r.bombs.push({id:++r.serial,actionSeq:p.seq,...grenadeLaunch(p),...(mega?{mega:MEGA_BLASTS-1}:{})});
  }
  consumeActions(counters,keys);
}
// ---- the dropped weapons -------------------------------------------------------
function spend(p){if(--p.ammo<=0){p.weapon=null;p.ammo=0;p.blade=0;p.charging=false;p.charge=0;}}
// The ray: one thick straight beam from the muzzle right out of the map. Everyone in
// its way loses two cells; the page along it is burnt away in one straight trench.
function fireRay(r,p){
  p.gun=RAY_COOLDOWN;spend(p);
  p.force-=p.face*RAY_RECOIL;
  if(!r)return;
  const y=p.y-15,x=p.x+p.face*22,end=p.face>0?WIDTH+60:-60;
  r.beams.push({id:++r.serial,owner:p.id,x,x2:end,y,life:BEAM_LIFE});
  for(const q of Object.values(r.people)){
    if(q.id===p.id||q.lives<=0||q.shield>0||q.koTime>0)continue;
    if(y+RAY_HALF<q.y-34||y-RAY_HALF>q.y+1||(q.x-x)*p.face<-8)continue;
    q.force+=p.face*420;q.dy=Math.min(q.dy,-120);q.ground=false;
    notify(r,q.x,y,"ink");addDamage(r,q,RAY_DAMAGE,p.face);
  }
  addCut(r,{kind:"line",x:Math.round(x),x2:Math.round(end),y:Math.round(y),r:RAY_HALF});
}
// The ball gun: a big ball that flies straight, through platforms, until it hits
// the page's edge or a player; there it goes off like a bomb and splits.
function fireBall(r,p){
  p.gun=BALL_COOLDOWN;spend(p);
  if(r)r.balls.push({id:++r.serial,owner:p.id,big:true,x:p.x+p.face*24,y:p.y-15,vx:p.face*BALL_SPEED,vy:0,life:6});
}
function splitBall(r,b){
  const back=b.x>=WIDTH-1?Math.PI:b.x<=1?0:Math.atan2(-b.vy,-b.vx);
  for(let i=0;i<BALL_SPLIT;i++){
    const a=back+(i/(BALL_SPLIT-1)-.5)*Math.PI*.9+(rnd(b.id+i)-.5)*.2,v=SMALL_SPEED*(.8+rnd(b.id*3+i)*.4);
    r.balls.push({id:++r.serial,owner:b.owner,big:false,x:b.x+Math.cos(a)*6,y:b.y+Math.sin(a)*6,vx:Math.cos(a)*v,vy:Math.sin(a)*v,bounces:0,life:3});
  }
}
function stepBalls(r,actors,platforms){
  if(!r.balls?.length)return;
  const height=worldHeight(r.map),next=[];
  for(const b of r.balls){
    b.life-=STEP;
    const nx=b.x+b.vx*STEP,ny=b.y+b.vy*STEP;
    const victim=Object.values(r.people).find(q=>q.id!==b.owner&&q.lives>0&&q.shield<=0&&!(q.koTime>0)&&
      Math.abs(q.x-nx)<(b.big?16:10)&&ny>q.y-36&&ny<q.y+4);
    if(b.big){
      const out=nx<=0||nx>=WIDTH||ny<=0||ny>=height;
      if(victim||out||b.life<=0){
        b.x=Math.max(0,Math.min(WIDTH,nx));b.y=Math.max(0,Math.min(height,ny));
        blast(r,{x:b.x,y:b.y,contactFraction:1},actors);splitBall(r,b);continue;
      }
      b.x=nx;b.y=ny;next.push(b);continue;
    }
    if(victim){
      const dir=Math.sign(b.vx)||1;victim.force+=dir*200;notify(r,victim.x,ny,"ink");addDamage(r,victim,SMALL_DAMAGE,dir);continue;
    }
    // walls of the page and the platforms' faces: bounce once, pop on the next contact
    let hitX=nx<=2||nx>=WIDTH-2,hitY=ny<=2||ny>=height-2;
    if(!hitX&&!hitY&&sweepTerrain(platforms,b.x,b.y,b.vx*STEP,b.vy*STEP,2,2))hitY=true;
    if(hitX||hitY){
      if(b.bounces>=1||b.life<=0){notify(r,b.x,b.y,"pop");continue;}
      b.bounces++;if(hitX)b.vx=-b.vx;if(hitY)b.vy=-b.vy;next.push(b);continue;
    }
    if(b.life<=0){notify(r,b.x,b.y,"pop");continue;}
    b.x=nx;b.y=ny;next.push(b);
  }
  r.balls=next;
}
// The light sword: hold J to grow the blade; only letting go yourself keeps that
// length (any other key, or a hit, drops the charge). Press J again to swing a fan.
function swordInput(r,p,keys,shotPress,press){
  if(p.charging){
    const other=press("jump")||press("down")||characterPress(keys,"bomb",p.counters.bomb||0)||!!keys.left||!!keys.right;
    if(other){p.charging=false;p.charge=0;return;}
    if(keys.fire){p.charge=Math.min(1,(p.charge||0)+STEP/SWORD_CHARGE);return;}
    p.charging=false;p.blade=SWORD_BASE+(p.charge||0)*SWORD_GROWTH;p.charge=0;return;
  }
  if(!shotPress)return;
  if(p.blade>0){slash(r,p,p.blade);p.blade=0;return;}
  p.charging=true;p.charge=0;
}
function slash(r,p,length){
  spend(p);
  if(!r)return;
  // in the air the swing turns a whole circle: everyone around is hit, and the
  // page is cut in a round hole (the bomb crater's shape, as wide as the blade)
  if(!p.ground){
    const hand=swordHand(p),reach=length+10,start=-Math.PI/2;
    r.slashes.push({id:++r.serial,owner:p.id,x:hand.x,y:hand.y,r:reach,a0:start,a1:start+p.face*Math.PI*2,face:p.face,spin:true,life:SLASH_LIFE*1.4});
    for(const q of Object.values(r.people)){
      if(q.id===p.id||q.lives<=0||q.shield>0||q.koTime>0)continue;
      const dx=q.x-hand.x,dy=q.y-16-hand.y;
      if(Math.hypot(dx,dy)>reach+12)continue;
      const dir=Math.sign(dx)||p.face;
      q.force+=dir*520;q.dy=Math.min(q.dy,-240);q.ground=false;
      notify(r,q.x,q.y-16,"ink");addDamage(r,q,swordDamage(length),dir);
    }
    addCut(r,{x:Math.round(hand.x),y:Math.round(hand.y),r:Math.round(reach)});
    return;
  }
  const hand=swordHand(p),[a0,a1]=swingAngles(p.face),reach=length+10;
  r.slashes.push({id:++r.serial,owner:p.id,x:hand.x,y:hand.y,r:reach,a0,a1,face:p.face,life:SLASH_LIFE});
  const fan={kind:"fan",x:Math.round(hand.x),y:Math.round(hand.y),r:Math.round(reach),a0,a1};
  for(const q of Object.values(r.people)){
    if(q.id===p.id||q.lives<=0||q.shield>0||q.koTime>0)continue;
    const dx=q.x-hand.x,dy=q.y-16-hand.y;
    if(Math.hypot(dx,dy)>reach+12)continue;
    let a=Math.atan2(dy,dx);while(a<a0)a+=Math.PI*2;
    if(a>a1&&Math.hypot(dx,dy)>14)continue;
    q.force+=p.face*520;q.dy=Math.min(q.dy,-200);q.ground=false;
    notify(r,q.x,q.y-16,"ink");addDamage(r,q,swordDamage(length),p.face);
  }
  addCut(r,fan);
}
function pickUp(r,p,d){
  if(d.kind==="potion")p.damage=Math.max(0,(p.damage||0)-POTION_HEAL);
  else if(d.kind==="bomb")p.mega=p.grenades;
  else{p.weapon=d.kind;p.ammo=AMMO[d.kind];p.charging=false;p.charge=0;p.blade=0;}
  r.bursts.push({id:++r.serial,kind:"pickup",item:d.kind,actor:p.id,x:d.x,y:d.y,life:1.6});
}
function consumeActions(counters,keys){
  for(const key of ["jump","down","shot","bomb"])counters[key]=Math.max(counters[key]||0,keys[key]||0);
}
// Both the room and the local predictor use this exact fixed-step integrator.
export function stepPlayer(p,keys,platforms,r=null){
  if(p.koTime>0||p.damage===DAMAGE_LIMIT){
    // A short input edge during flight cannot reappear as a fresh tap after respawn.
    consumeActions(p.counters,keys);
    Object.assign(p,knockoutPose(p,STEP));
    return;
  }
  const heading=Number(!!keys.right)-Number(!!keys.left);
  p.heading=heading;
  if(heading)p.face=heading;
  p.flipTime=Math.max(0,(p.flipTime||0)-STEP);
  act(r,p,keys);
  p.gun-=STEP;p.shield-=STEP;p.bombWait-=STEP;p.drop-=STEP;
  const oldY=p.y,oldX=p.x;
  p.dx=heading*244+p.force;p.x+=p.dx*STEP;p.force*=PLAYER_FORCE_DECAY;
  p.dy=Math.min(880,p.dy+1080*STEP);p.y+=p.dy*STEP;
  let floor=Infinity;
  if(p.dy>=0&&p.drop<=0){
    const following=p.ground&&p.x!==oldX&&Number.isFinite(landingY(platforms,oldX,oldY,oldY+.2,9));
    floor=landingY(platforms,p.x,oldY,p.y,9,following);
    if(following&&floor<oldY-15){p.x=oldX;p.dx=0;floor=landingY(platforms,oldX,oldY,p.y,9);}
  }
  if(Number.isFinite(floor)){p.y=floor;p.dy=0;p.ground=true;p.jumps=2;p.flipTime=0;p.jumpStarted=false;}
  else{if(p.ground)p.jumps=Math.min(p.jumps,1);p.ground=false;}
}

function advanceGrenades(r,actors){
  const next=[],explosions=[];
  const surface=layout(r),height=worldHeight(r.map);
  for(const b of r.bombs){
    if(b.placed)continue;
    const result=stepGrenade(b,STEP,surface,height);
    if(result.status==="detonated")explosions.push({...result,mega:b.mega||0,owner:b.owner,id:b.id});
    if(result.status==="flying"){
      const {x,y,vx,vy,rolling,fuse}=result;
      Object.assign(b,{x,y,vx,vy,rolling,fuse});
      next.push(b);
    }
  }
  r.bombs=next;
  explosions.sort((a,b)=>a.contactFraction-b.contactFraction);
  for(const e of explosions){
    blast(r,e,actors);
    // the upgraded bomb hops up out of its own crater and goes off again
    if(e.mega>0)r.bombs.push({id:++r.serial,owner:e.owner,x:e.x,y:e.y-6,vx:(Math.sign(e.vx)||1)*150,vy:-420,fuse:MEGA_HOP_FUSE,mega:e.mega-1});
  }
}

function step(r){
  // rooms saved by an earlier build have none of the newer lists yet
  r.balls??=[];r.beams??=[];r.slashes??=[];
  const dt=STEP,ppl=Object.values(r.people),platforms=layout(r);
  const actors=[];
  for(const p of ppl){
    if(!p.lives)continue;
    const keys=r.time-p.seen<INPUT_FRESH_MS?p.input:{};
    if(Number.isFinite(keys.clientAt)&&keys.clientAt!==p.clientAt){
      p.clientAt=keys.clientAt;p.inputWorldAt=r.time;
    }
    let fromX=p.x,fromY=p.y;
    const inFlight=p.koTime>0;
    stepPlayer(p,keys,platforms,r);
    if(p.koTime>0)continue;
    if(inFlight||p.y>worldHeight(r.map)+32||p.x< -47||p.x>WIDTH+47){
      if(r.phase==="fight")p.lives--;
      if(p.lives>0)respawn(r,p);
      fromX=p.x;fromY=p.y; // respawning never sweeps the actor across the document
    }
    if(p.lives)actors.push({id:p.id,lives:p.lives,x:p.x,y:p.y,fromX,fromY});
  }
  for(const s of r.shots){
    const old=s.x;s.x+=s.v*dt;s.life-=dt;
    const hit=ppl.filter(p=>p.id!==s.owner&&p.lives>0&&p.shield<=0&&!(p.koTime>0)&&s.y>=p.y-32&&s.y<=p.y+1&&Math.min(old,s.x)-10<=p.x&&Math.max(old,s.x)+10>=p.x).sort((a,b)=>Math.abs(a.x-old)-Math.abs(b.x-old))[0];
    if(hit){
      const direction=Math.sign(s.v)||-hit.face;
      hit.force+=direction*295;hit.dy=Math.min(hit.dy,-94);hit.ground=false;
      s.life=0;notify(r,hit.x,s.y,"ink");
      if(s.owner)addDamage(r,hit,PISTOL_DAMAGE,direction);
    }
  }
  r.shots=r.shots.filter(s=>s.life>0);
  if(r.bombs.length)advanceGrenades(r,actors);
  stepBalls(r,actors,layout(r));
  r.beams=(r.beams||[]).filter(b=>(b.life-=dt)>0);
  r.slashes=(r.slashes||[]).filter(b=>(b.life-=dt)>0);
  if(r.phase==="lobby"||r.phase==="fight"){
    stepDrops(r,dt,layout(r),worldHeight(r.map));
    for(const d of [...r.drops]){
      const p=ppl.find(q=>q.lives>0&&!(q.koTime>0)&&touchesDrop(q,d));
      if(p){pickUp(r,p,d);dropGone(r,d);}
    }
  }
}
function ageBursts(r){
  r.bursts=r.bursts.filter(e=>{
    e.life=e.kind==="knockout"?1-(r.time-e.at)/1000:e.life-STEP;
    return e.life>0;
  });
}
export function advance(r,now,inputs=[],catchupMs=MAX_CATCHUP_MS){
  for(const row of inputs){const p=r.people[row.id];if(!p||p.seat!==row.seat||row.serial<=p.seq)continue;p.seq=row.serial;p.seen=row.seen;p.input=JSON.parse(row.input);}
  for(const p of Object.values(r.people))if(now-p.seen>GRACE)delete r.people[p.id];
  const count=Object.keys(r.people).length;
  if(!count){Object.assign(r,emptyRoom(now,r.map));return;}
  if(r.phase==="countdown"&&count<2)restore(r,"lobby");
  if(r.phase==="lobby"&&count>=2){restore(r,"countdown");r.endAt=now+5000;}
  if(r.phase==="countdown"&&now>=r.endAt)restore(r,"fight");
  if(r.phase==="result"&&now>=r.endAt){r.round++;restore(r,"lobby");}
  r.time=Math.max(r.time,now-catchupMs);
  while(r.time+STEP*1000<=now){
    r.time+=STEP*1000;
    if(r.phase!=="result")step(r);
    if(r.bursts.length)ageBursts(r);
  }
  if(r.phase==="fight"){
    const alive=Object.values(r.people).filter(p=>p.lives>0);
    if(alive.length<=1&&!alive.some(p=>p.koTime>0)){r.phase="result";r.winner=alive[0]?.id||"";r.endAt=now+5500;}
  }
}
export function view(r,myId,map=r.map){
  if(r.mapId&&map?.id!==r.mapId)throw Error("The room map isn't ready yet.");
  return {...(map?{map}:{}),myId,time:r.time,phase:r.phase,round:r.round,endAt:r.endAt,winner:r.winner,broken:r.broken||[],craters:r.craters||[],damagedGlyphs:r.damagedGlyphs||[],shots:r.shots,bombs:r.bombs.filter(b=>!b.placed),bursts:r.bursts,
    balls:r.balls||[],beams:r.beams||[],slashes:r.slashes||[],drops:r.drops||[],
    players:Object.values(r.people).map(p=>{
      const visible={id:p.id,slot:p.slot,color:p.color,force:p.force||0,heading:p.heading??(Number(!!p.input?.right)-Number(!!p.input?.left)),damage:p.damage||0,koTime:p.koTime||0,x:p.x,y:p.y,dx:p.dx,dy:p.dy,face:p.face,shield:p.shield,flipTime:p.flipTime||0,flipDir:p.flipDir||p.face,flipSeq:p.flipSeq||0,lives:p.lives,grenades:p.grenades,ground:p.ground,
        weapon:p.weapon||null,ammo:p.ammo||0,mega:p.mega||0,charging:!!p.charging,charge:p.charge||0,blade:p.blade||0};
      if(p.id!==myId)return visible;
      return {...visible,drop:p.drop,jumps:p.jumps,jumpStarted:!!p.jumpStarted,gun:p.gun,bombWait:p.bombWait,
        spawn:p.spawn||0,firing:!p.koTime&&!!p.input?.fire,
        counters:{...p.counters},clientAt:p.clientAt||0,inputWorldAt:p.inputWorldAt||0};
    })};
}
