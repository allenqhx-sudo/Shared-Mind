import test from "node:test";
import assert from "node:assert/strict";
import {advance,colors,emptyRoom,enter,GRENADE_FUSE,KO_DURATION,LIVES,STEP,view,WIDTH,DAMAGE_LIMIT,PISTOL_DAMAGE,GRENADE_DAMAGE} from "./arena.mjs";
import {joinRoom,leaveRoom,runFrame,snapshot} from "./room.mjs";

const floor=1600;
const stepMs=STEP*1000;

function arena(ids=["a","b"],extraTiles=[]){
  const map={id:"damage-page",scene:{version:2,width:WIDTH,height:3200,nodes:[]},tiles:[
    {id:"floor",x:0,y:floor,w:WIDTH,h:16},...extraTiles
  ]};
  const room=emptyRoom(1000,map);
  ids.forEach((id,i)=>{
    const p=enter(room,id,colors[i],id,1000);
    Object.assign(p,{x:400+i*30,y:floor,ground:true,face:i===0?1:-1,shield:0});
  });
  room.phase=ids.length===1?"lobby":"fight";
  return room;
}

function tick(room,inputs={}){
  const time=room.time+stepMs;
  const rows=Object.values(room.people).map(p=>({
    id:p.id,seat:p.seat,serial:p.seq+1,seen:time,input:JSON.stringify(inputs[p.id]||{})
  }));
  advance(room,time,rows);
}

function finishThrow(room,inputs={}){
  for(let i=0;i<Math.ceil(GRENADE_FUSE/STEP)&&room.bombs.length;i++)tick(room,inputs);
  assert.equal(room.bombs.length,0);
}

function playerSnapshot(room,viewer,id){
  return view(room,viewer).players.find(p=>p.id===id);
}

test("a character's J takes one cell from its opponent and a shared K blast takes three from both characters",()=>{
  const pistol=arena();
  tick(pistol,{a:{shot:1}});
  assert.equal(pistol.people.a.damage,0);
  assert.equal(pistol.people.b.damage,PISTOL_DAMAGE);
  assert.equal(pistol.people.b.lives,LIVES);
  for(const viewer of ["a","b"]){
    assert.equal(playerSnapshot(pistol,viewer,"b").damage,PISTOL_DAMAGE);
    assert.equal(playerSnapshot(pistol,viewer,"b").koTime,0);
  }
  const blast=arena();
  blast.people.b.x=730;
  tick(blast,{a:{bomb:1}});
  finishThrow(blast,{a:{right:true,bomb:1}});
  assert.equal(blast.bursts.filter(e=>e.kind==="blast").length,1);
  assert.equal(blast.people.a.grenades,4);
  assert.equal(blast.people.a.damage,GRENADE_DAMAGE);
  assert.ok(blast.people.a.force<0);
  assert.equal(blast.people.b.damage,GRENADE_DAMAGE);
  assert.equal(blast.people.a.lives,LIVES);
  assert.equal(blast.people.b.lives,LIVES);
});

test("spawn shields block the timed blast independently for the thrower and opponents",()=>{
  const gun=arena();
  gun.people.b.shield=.3;
  tick(gun,{a:{shot:1}});
  assert.equal(gun.people.b.damage,0);
  for(const shielded of ["a","b"]){
    const r=arena(["a","b","c"]);
    r.people[shielded].shield=1.25;
    r.people.b.x=700;r.people.c.x=650;
    tick(r,{a:{bomb:1}});
    finishThrow(r,{a:{right:true,bomb:1}});
    assert.equal(r.bursts.filter(e=>e.kind==="blast").length,1);
    assert.equal(r.people[shielded].force,0);
    assert.equal(r.people.a.damage,shielded==="a"?0:GRENADE_DAMAGE);
    assert.equal(r.people.b.damage,shielded==="b"?0:GRENADE_DAMAGE);
    assert.equal(r.people.c.damage,GRENADE_DAMAGE);
  }
});

test("the fuse samples both sides of the blast radius for the thrower and opponents",()=>{
  for(const distance of [135,155]){
    const r=arena();
    r.people.a.x=550-distance;r.people.b.x=550+distance;
    r.bombs.push({id:98,owner:"a",x:550,y:floor-15,vx:0,vy:0,fuse:STEP});
    tick(r);
    for(const p of Object.values(r.people)){
      assert.equal(p.damage,distance===135?GRENADE_DAMAGE:0);
      assert.equal(!!p.force,distance===135);
    }
  }
});

test("a thrower can follow their grenade into its blast and lose one life when its health runs out",()=>{
  const r=arena(),thrower=r.people.a;
  r.people.b.x=950;
  thrower.damage=GRENADE_DAMAGE;
  const initialSpawn=thrower.spawn;
  tick(r,{a:{bomb:1}});
  assert.equal(thrower.damage,GRENADE_DAMAGE);
  assert.equal(thrower.koTime,0);
  assert.equal(r.bombs.length,1);
  assert.equal(r.bombs[0].owner,thrower.id);
  assert.deepEqual(r.bursts,[]);
  finishThrow(r,{a:{right:true,bomb:1}});
  const knockout=r.bursts.filter(e=>e.kind==="knockout"&&e.actor===thrower.id);
  assert.equal(knockout.length,1);
  assert.equal(knockout[0].at,r.time);
  assert.equal(thrower.koTime,KO_DURATION);
  assert.equal(thrower.damage,DAMAGE_LIMIT);
  for(let i=0;i<KO_DURATION/STEP;i++){
    assert.equal(thrower.lives,LIVES);
    tick(r);
  }
  assert.equal(r.time-knockout[0].at,500);
  assert.equal(thrower.lives,LIVES-1);
  assert.equal(thrower.damage,0);
  for(let i=0;i<20;i++)tick(r);
  assert.equal(thrower.spawn,initialSpawn+1);
  assert.equal(thrower.lives,LIVES-1);
  assert.equal(r.people.b.damage,0);
});

test("losing the last cell starts one half-second flight shared by both views, locks controls and spends exactly one stock",()=>{
  // The struck player has solid columns on both sides that cover multiple viewports.
  const columns=[250,310,520,580,640,700].map(x=>({id:"column"+x,x,y:0,w:16,h:3000}));
  const r=arena(["a","b","c"],columns),target=r.people.b;
  Object.assign(r.people.c,{x:r.people.a.x,face:1});
  target.damage=DAMAGE_LIMIT-PISTOL_DAMAGE;
  const firstStock=target.lives;
  tick(r,{a:{shot:1},c:{shot:1}});
  assert.equal(KO_DURATION,.5);
  assert.equal(target.koTime,KO_DURATION);
  assert.equal(target.damage,DAMAGE_LIMIT);
  assert.equal(target.lives,firstStock);
  for(const id of ["a","b"]){
    const snap=view(r,id);
    const events=snap.bursts.filter(e=>e.kind==="knockout");
    assert.equal(events.length,1);
    assert.equal(events[0].actor,"b");
    assert.equal(events[0].at,r.time);
    assert.equal(snap.players.find(p=>p.id==="b").koTime,KO_DURATION);
  }

  const idle=structuredClone(r),stockStart=r.time;
  const ammo=target.grenades;
  let left=target.x,right=target.x,lastPress=0;
  const eventIds=new Set();
  for(let i=1;i<=KO_DURATION/STEP+1&&target.lives===firstStock;i++){
    lastPress=i;
    const hostile={left:true,jump:i,down:i,shot:i,fire:true,bomb:i};
    tick(r,{b:hostile});
    tick(idle);
    const control=idle.people.b;
    assert.deepEqual([target.x,target.y,target.lives],[control.x,control.y,control.lives]);
    for(const e of r.bursts)if(e.kind==="knockout"&&e.actor==="b")eventIds.add(e.id);
    assert.ok(r.shots.every(s=>s.owner!=="b"));
    assert.ok(r.bombs.every(b=>b.owner!=="b"));
    if(target.lives===firstStock){
      assert.equal(target.damage,DAMAGE_LIMIT);
      assert.equal(target.grenades,ammo);
      left=Math.min(left,target.x);
      right=Math.max(right,target.x);
    }
  }
  assert.ok(eventIds.size<=1);
  assert.ok(left<50||right>WIDTH-50,"the character passes through the columns toward a real side boundary");
  assert.equal(r.time-stockStart,KO_DURATION*1000);
  assert.equal(target.lives,firstStock-1);
  assert.equal(target.damage,0);
  assert.equal(target.koTime,0);
  assert.ok(target.shield>0);
  // Key-up leaves the last keydown counters in a real client's packet.
  const released={left:false,fire:false,jump:lastPress,down:lastPress,shot:lastPress,bomb:lastPress};
  tick(r,{b:released});
  assert.equal(target.grenades,ammo);
  assert.ok(r.shots.every(s=>s.owner!=="b"));
  assert.ok(r.bombs.every(b=>b.owner!=="b"));
  assert.ok(target.ground);
  assert.equal(target.jumps,2);
  assert.equal(target.dy,0);
  for(let i=0;i<12;i++)tick(r);
  assert.equal(target.lives,firstStock-1);
});

test("a countdown knockout from an opponent resets the character without spending a stock",()=>{
  const r=arena(),target=r.people.b;
  r.phase="countdown";r.endAt=r.time+5000;
  target.damage=GRENADE_DAMAGE;target.x=710;
  const previousSpawn=target.spawn;
  tick(r,{a:{bomb:1}});
  finishThrow(r);
  assert.equal(target.koTime,KO_DURATION);
  assert.equal(target.damage,DAMAGE_LIMIT);
  assert.equal(target.lives,LIVES);
  for(let i=0;i<=KO_DURATION/STEP;i++)tick(r);
  assert.equal(r.phase,"countdown");
  assert.equal(target.spawn,previousSpawn+1);
  assert.equal(target.lives,LIVES);
  assert.equal(target.damage,0);
  assert.equal(target.koTime,0);
});

test("an ordinary ring-out also clears just the lost stock's accumulated damage",()=>{
  const r=arena(),a=r.people.a,b=r.people.b;
  a.damage=2;
  b.damage=4;
  b.x=WIDTH+100;
  tick(r);
  assert.equal(b.lives,LIVES-1);
  assert.equal(b.damage,0);
  assert.equal(b.koTime,0);
  assert.equal(a.damage,2);
  assert.equal(a.lives,LIVES);
});

for(const stagger of [false,true]){
  test(stagger?"overlapping last-stock flights finishing a tick apart cannot award an early winner":
    "two last-stock players knocked out on the same tick draw the round",()=>{
    const r=arena();
    Object.assign(r.people.a,{lives:1,damage:DAMAGE_LIMIT-PISTOL_DAMAGE,x:400});
    Object.assign(r.people.b,{lives:1,damage:DAMAGE_LIMIT-PISTOL_DAMAGE,x:500});
    tick(r,stagger?{b:{shot:1}}:{a:{shot:1},b:{shot:1}});
    if(stagger)tick(r,{a:{shot:1}});
    const starts={},ends={};
    for(let i=0;i<40;i++){
      for(const p of Object.values(r.people)){
        if(p.koTime>0&&starts[p.id]===undefined)starts[p.id]=r.time;
        if(!p.lives&&ends[p.id]===undefined)ends[p.id]=r.time;
      }
      if(Object.keys(ends).length===2)break;
      assert.equal(r.phase,"fight");
      tick(r);
    }
    assert.equal(Object.keys(starts).length,2);
    assert.equal(Object.keys(ends).length,2);
    assert.equal(Math.abs(starts.a-starts.b),stagger?stepMs:0);
    assert.equal(Math.abs(ends.a-ends.b),stagger?stepMs:0);
    assert.equal(r.phase,"result");
    assert.equal(r.winner,"");
  });
}

test("older room records start undamaged; subsequent damage survives a seat refresh and host change",()=>{
  let rec=joinRoom(null,"a",colors[0],"first",1000);
  rec=joinRoom(rec,"b",colors[1],"guest",1000);
  const legacy=JSON.parse(rec.state);
  legacy.phase="fight";
  for(const [id,p] of Object.entries(legacy.people)){
    delete p.damage;
    delete p.koTime;
    Object.assign(p,{x:id==="a"?420:450,y:154,ground:true,shield:0,face:id==="a"?1:-1});
  }
  rec.state=JSON.stringify(legacy);
  for(const p of snapshot(rec,"b").players){
    assert.equal(p.damage,0);
    assert.equal(p.koTime,0);
  }
  const input={id:"a",seat:"first",serial:1,seen:1025,input:JSON.stringify({shot:1})};
  rec=runFrame(rec,"a","first",1025,[input]);
  rec=joinRoom(rec,"b",colors[1],"new-tab",1050);
  rec=runFrame(rec,"b","new-tab",3700,[]);
  assert.equal(rec.host,"b");
  for(const viewer of ["a","b"]){
    const p=snapshot(rec,viewer).players.find(p=>p.id==="b");
    assert.equal(p.damage,PISTOL_DAMAGE);
    assert.equal(p.lives,LIVES);
  }
});

test("a new room host completes a knockout already in flight at the original deadline, once",()=>{
  const room=arena(["a","b","c"]);
  room.people.b.damage=DAMAGE_LIMIT-PISTOL_DAMAGE;
  const {map,...initial}=room;
  let rec={host:"a",at:1000,state:JSON.stringify(initial)};
  const shot={id:"a",seat:"a",serial:1,seen:1025,input:JSON.stringify({shot:1})};
  rec=runFrame(rec,"a","a",1025,[shot],map);
  const hit=snapshot(rec,"b",map).bursts.find(e=>e.kind==="knockout"&&e.actor==="b");
  assert.equal(hit.at,1025);
  rec=joinRoom(rec,"b",colors[1],"fresh",1075,map);
  rec=leaveRoom(rec,"a","a",1125,map);
  assert.equal(rec.host,"b");
  const inFlight=snapshot(rec,"c",map).players.find(p=>p.id==="b");
  assert.equal(inFlight.damage,DAMAGE_LIMIT);
  assert.ok(inFlight.koTime>0&&inFlight.koTime<KO_DURATION);
  const deadline=hit.at+KO_DURATION*1000;
  rec=runFrame(rec,"b","fresh",deadline-stepMs,[],map);
  const last=snapshot(rec,"b",map).players.find(p=>p.id==="b");
  assert.equal(last.lives,LIVES);
  assert.ok(last.koTime>0);
  for(const time of [deadline,deadline,deadline+stepMs]){
    rec=runFrame(rec,"b","fresh",time,[],map);
    const after=snapshot(rec,"c",map).players.find(p=>p.id==="b");
    assert.equal(after.lives,LIVES-1);
    assert.equal(after.koTime,0);
    assert.equal(after.damage,0);
  }
});
