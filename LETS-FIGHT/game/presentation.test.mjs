import test from "node:test";
import assert from "node:assert/strict";
import {createPresentation,objects} from "./drawing.mjs";
import {knockoutPose,KO_DURATION,DAMAGE_LIMIT,grenadeLaunch,stepGrenade,stepPlayer,layout,STEP,GRENADE_FUSE} from "./arena.mjs";

import {createPrediction} from "./prediction.mjs";

const base = {
  myId: "a", time: 1000, phase: "fight", round: 1, broken: [],
  players: ["a","b"].map((id,i)=>({id, x:100*i, y:100, dx:0, dy:0, ground:true, face:1, shield:0, lives:3, grenades:2})),
  shots:[], bombs:[], bursts:[]
};
const next = () => structuredClone(base);

test("remote positions blend between snapshots but a respawn snaps; predicted self is visual only", () => {
  const draw=createPresentation();
  draw.accept(next(),10);
  const snapshot=next(); snapshot.time+=100; snapshot.players[1].x=140;
  draw.accept(snapshot,110);
  assert.equal(draw.sample(110).players[1].x,100);
  const frame=draw.sample(160,{x:12,lives:0,shield:0});
  assert.equal(frame.players[1].x,120);
  assert.equal(frame.players[0].x,12);
  assert.equal(frame.players[0].lives,3);
  assert.equal(snapshot.players[0].x,0);
  const respawn=structuredClone(snapshot);
  respawn.time+=100; respawn.players[1].x=105; respawn.players[1].lives=2;
  draw.accept(respawn,210);
  assert.equal(draw.sample(210).players[1].x,105);
});

test("immediate weapon feedback is replaced by the owner's authority and never changes the world", () => {
  const draw=createPresentation(); draw.accept(next(),10); draw.sample(11);
  const keys={clientAt:16,shot:1,bomb:1,fire:true};
  const launch=draw.sample(17,null,keys);
  assert.equal(launch.shots.length,1); assert.equal(launch.bombs.length,1);
  assert.ok(draw.sample(36,null,keys).bombs[0].x>launch.bombs[0].x);
  const confirmed=next(); confirmed.time+=50;
  confirmed.players[0].grenades=1;
  confirmed.shots=[{id:1,owner:"a",x:52,y:85,v:720}];
  confirmed.bombs=[{id:2,owner:"a",x:11,y:69,vx:215,vy:-196}];
  draw.accept(confirmed,60);
  const after=draw.sample(65,null,keys);
  assert.equal(after.shots.length,1); assert.equal(after.bombs.length,1);
  assert.equal(after.bombs[0].id,2);
  assert.equal(draw.sample(180,null,{...keys,bomb:2,shot:2}).bombs.length,1);
  const idle=draw.sample(740,null,{...keys,bomb:3,shot:3});
  assert.deepEqual(idle.broken,[]); assert.deepEqual(idle.bursts,[]);
  const round=next(); round.time+=1000; round.round++;
  draw.accept(round,1020);
  const stale=draw.sample(1040,null,keys);
  assert.equal(stale.shots.length,0); assert.equal(stale.bombs.length,0);
  draw.reset(); assert.equal(draw.sample(1050),null);
});

test("an action first observed in an authoritative snapshot is not predicted a second time", () => {
  const draw=createPresentation(); draw.accept(next(),0); draw.sample(0);
  const authoritative=next(); authoritative.time+=25;
  Object.assign(authoritative.players[0],{counters:{bomb:1,shot:1},grenades:1,gun:.2,bombWait:.375});
  authoritative.bombs=[{id:10,owner:"a",x:5,y:76,vx:215,vy:-218}];
  authoritative.shots=[{id:11,owner:"a",x:34,y:85,v:720}];
  draw.accept(authoritative,25);
  const frame=draw.sample(26,null,{shot:1,bomb:1,fire:true,clientAt:21});
  assert.equal(frame.shots.length,1); assert.equal(frame.bombs.length,1);
});

test("slow network frames keep the opponent moving and the local launch visible until confirmation", () => {
  const draw=createPresentation(); draw.accept(next(),0); draw.sample(0);
  const state=next(); state.time+=300; state.players[1].x=170; state.players[1].dx=230;
  draw.accept(state,300);
  const keys={shot:1,bomb:1,clientAt:310};
  const first=draw.sample(310,null,keys), middle=draw.sample(470,null,keys), late=draw.sample(590,null,keys);
  assert.ok(first.players[1].x < middle.players[1].x);
  assert.ok(middle.players[1].x < late.players[1].x);
  assert.equal(late.shots.length,1); assert.equal(late.bombs.length,1);
  const confirmed=next(); confirmed.time+=675; confirmed.players[0].grenades=1;
  confirmed.shots=[{id:12,owner:"a",x:240,y:85,v:720}];
  confirmed.bombs=[{id:13,owner:"a",x:70,y:50,vx:215,vy:0}];
  draw.accept(confirmed,675);
  const joined=draw.sample(676,null,keys);
  assert.deepEqual(joined.bombs.map(({id})=>id),[13]);
  assert.ok(draw.sample(760,null,keys).shots[0].x >= joined.shots[0].x);
});

test("double jump keeps its direction and animation clock across old packets, then clears at landing", () => {
  const draw=createPresentation();
  const flying=next();
  for (const p of flying.players) Object.assign(p,{ground:false, flipTime:0, flipDir:1, flipSeq:0});
  draw.accept(flying,0);
  assert.equal(draw.sample(15).players[0].flipTime,0);
  const flip={ground:false, flipSeq:2, flipDir:-1, flipTime:0.40};
  let me=draw.sample(20,flip).players[0];
  assert.ok(me.flipTime>0.39 && me.flipDir===-1);
  const old=structuredClone(flying); old.time+=100;
  Object.assign(old.players[0],{ground:true,flipSeq:0});
  Object.assign(old.players[1],{flipTime:0.30,flipDir:1,flipSeq:7});
  draw.accept(old,160);
  const delayed=draw.sample(160,{ground:true,flipSeq:0,flipTime:0});
  assert.ok(Math.abs(delayed.players[0].flipTime-0.26)<0.0001);
  assert.ok(delayed.players[1].flipTime>0);
  const confirmation=structuredClone(old);confirmation.time+=75;
  Object.assign(confirmation.players[0],flip);
  draw.accept(confirmation,235);
  me=draw.sample(235,flip).players[0];
  assert.ok(me.flipTime<0.2 && me.flipDir===-1);
  assert.equal(draw.sample(430,flip).players[0].flipTime,0);
  assert.equal(draw.sample(431,{...flip,ground:true}).players[0].flipTime,0);
  assert.ok(draw.sample(500,{...flip,flipSeq:4}).players[0].flipTime>0.39);
  assert.equal(draw.sample(510,{...flip,ground:true,flipSeq:4}).players[0].flipTime,0);
});

test("only the airborne sprite rotates around its center; the name tag stays level", () => {
  const stack=[],rotations=[],labels=[],translates=[];
  let angle=0;
  const c={clearRect(){},save(){stack.push(angle);},restore(){angle=stack.pop();},
    translate(x,y){translates.push([x,y]);},scale(){},rotate(r){rotations.push(r);angle+=r;},
    fillRect(){},fillText(){labels.push(angle);}};
  const s=next();
  Object.assign(s.players[0],{ground:false,flipDir:-1,flipSeq:1,flipTime:0.21});
  objects(c,s,0,"a",0,false);
  assert.ok(Math.abs(rotations[0]+Math.PI)<0.0001);
  assert.ok(translates.some(([x,y])=>x===0&&y===-18));
  assert.deepEqual(labels,[0]);assert.equal(rotations.length,1);
  objects(c,s,0,"a",0,true);
  assert.equal(rotations.length,1);
});

test("remote motion survives gaps between packets but freezes after the prediction horizon", () => {
  const draw=createPresentation();
  const moving=next();
  Object.assign(moving.players[1],{x:100,dx:244,ground:true});
  draw.accept(moving,0);
  let prior=draw.sample(0).players[1];
  for(let t=16;t<=480;t+=16){
    const current=draw.sample(t).players[1];
    assert.ok(current.x>prior.x+3&&current.x<prior.x+5);
    prior=current;
  }
  assert.equal(draw.sample(1200).players[1].x,draw.sample(1600).players[1].x);
});

test("remote downward projection lands on the crater floor, not the original card top", () => {
  const draw=createPresentation();
  const falling=next();
  falling.craters=[{x:200,y:266,r:42}];
  Object.assign(falling.players[1],{x:200,y:245,ground:false,dy:130,dx:0});
  draw.accept(falling,0);
  const landed=draw.sample(400).players[1];
  assert.ok(landed.ground);
  assert.ok(landed.y > 305 && landed.y <= 308);
  assert.equal(falling.players[1].y,245);
});

test("the owner and peer see the same timed throw pass a wall and actor, bounce and roll until its fuse expires",()=>{
  const room=next(),floor={id:"floor",x:50,y:200,w:800,h:25};
  room.map={id:"arc",scene:{version:2,height:1900},tiles:[floor,{id:"wall",x:145,y:130,w:3,h:70}]};
  room.craters=[];
  Object.assign(room.players[0],{x:100,y:200});
  Object.assign(room.players[1],{x:170,y:170});
  const owner=createPresentation(),peer=createPresentation();
  const keys={bomb:1,clientAt:1};
  owner.accept(room,1);owner.sample(1);owner.sample(1,null,keys);
  let bomb={id:9,...grenadeLaunch(room.players[0])};
  peer.accept({...room,myId:"b",bombs:[bomb]},1);
  const terrain=layout(room);
  let bounced=false,rolled=false;
  for(let tick=1;tick<=Math.round(GRENADE_FUSE/STEP);tick++){
    const before=bomb;
    bomb={...bomb,...stepGrenade(bomb,STEP,terrain,room.map.scene.height)};
    const ms=Math.round(tick*STEP*1000),at=1+ms;
    bounced ||= before.vy>0&&bomb.vy<0;
    rolled ||= !!bomb.rolling;
    if([8,24,32].includes(tick)){
      const update={...room,time:room.time+ms,bombs:[bomb],
        players:[{...room.players[0],grenades:1,counters:{bomb:1}},room.players[1]]};
      owner.accept(update,at);peer.accept({...update,myId:"b"},at);
    }
    for(const [draw,input] of [[owner,keys],[peer,{}]]){
      const frame=draw.sample(at,null,input);
      assert.deepEqual(frame.bursts,[]);
      assert.deepEqual(frame.craters,[]);
      if(bomb.status==="detonated"){
        assert.equal(frame.bombs.length,0);
      }else{
        assert.equal(frame.bombs.length,1);
        const visible=frame.bombs[0];
        if(tick>=8)assert.equal(visible.id,9);
        for(const key of ["x","y","vx","vy","fuse"])
          assert.ok(Math.abs(visible[key]-bomb[key])<1e-6,key+" diverged on tick "+tick);
        assert.equal(!!visible.rolling,!!bomb.rolling);
      }
    }
  }
  assert.ok(bounced&&rolled&&bomb.x>room.players[1].x+100);
  const confirmed={...room,time:room.time+1000,craters:[{x:bomb.x,y:bomb.y,r:85}],
    bombs:[],bursts:[{id:10,x:bomb.x,y:bomb.y,kind:"blast",life:.42}]};
  for(const [draw,myId] of [[owner,"a"],[peer,"b"]]){
    draw.accept({...confirmed,myId},1001);
    const frame=draw.sample(1001);
    assert.deepEqual(frame.craters,confirmed.craters);assert.deepEqual(frame.bursts,confirmed.bursts);
  }
});

test("a delayed acknowledgment keeps one continuous grenade and a late pre-blast packet cannot show it again",()=>{
  const draw=createPresentation(),room=next();
  room.map={id:"lag",scene:{version:2,height:1800},tiles:[]};
  room.craters=[];
  draw.accept(room,0);draw.sample(0);
  const keys={clientAt:10,bomb:1};
  const launch=draw.sample(10,null,keys).bombs[0];
  assert.ok(launch);
  const before=draw.sample(710,null,keys).bombs[0];
  assert.ok(before&&before.fuse<.26);
  let bomb={...grenadeLaunch(room.players[0]),id:17};
  for(let i=0;i<10;i++)Object.assign(bomb,stepGrenade(bomb,STEP,[],1800));
  const packet={...room,time:1250,bombs:[{...bomb}],players:[{...room.players[0],grenades:1,counters:{bomb:1}},room.players[1]]};
  draw.accept(packet,710);
  const after=draw.sample(710,null,keys);
  assert.deepEqual(after.bombs.map(b=>b.id),[17]);
  assert.ok(Math.abs(after.bombs[0].x-before.x)<1e-5);
  assert.ok(Math.abs(after.bombs[0].fuse-before.fuse)<1e-5);
  const elapsed=draw.sample(1800,null,keys);
  assert.deepEqual(elapsed.bombs,[]);
  for(let i=0;i<4;i++)Object.assign(bomb,stepGrenade(bomb,STEP,[],1800));
  draw.accept({...packet,time:1350,bombs:[{...bomb}]},1820);
  const late=draw.sample(1820,null,keys);
  assert.deepEqual(late.bombs,[]);assert.deepEqual(late.bursts,[]);assert.deepEqual(late.craters,[]);
});

test("a grenade passes through existing holes, falls from its apex, and exits without an airburst",()=>{
  const room=next();
  room.map={id:"opening-map",scene:{version:2,height:900},tiles:[{id:"floor",x:130,y:175,w:140,h:4}]};
  room.craters=[{x:200,y:177,r:30}];
  room.bombs=[{id:8,owner:"a",x:200,y:150,vx:0,vy:0,fuse:GRENADE_FUSE,rolling:false}];
  const draw=createPresentation();draw.accept(room,0);
  const inFlight=draw.sample(340);
  assert.ok(inFlight.bombs[0].y>179);
  assert.deepEqual(inFlight.craters,room.craters);
  assert.deepEqual(inFlight.bursts,[]);
  const outside=structuredClone(room);
  outside.time+=1300;
  Object.assign(outside.bombs[0],{x:200,y:890,vx:0,vy:690});
  draw.accept(outside,1300);
  const departed=draw.sample(1340);
  assert.equal(departed.bombs.length,0);
  assert.deepEqual(departed.bursts,[]);
  assert.deepEqual(departed.craters,room.craters);
});

test("a nonlethal blast moves local and remote bodies on the room's damping curve across a packet gap",()=>{
  const room=next();room.map={id:"flight",scene:{version:2,height:2100},tiles:[]};
  const owner=createPresentation(),peer=createPresentation(),prediction=createPrediction();
  const target=room.players[0];
  Object.assign(target,{x:400,y:800,ground:false,damage:0,heading:0,force:0,drop:0});
  owner.accept(room,0);prediction.accept(room,0);peer.accept({...room,myId:"b"},0);
  const hit=structuredClone(room);hit.time+=100;
  Object.assign(hit.players[0],{x:410,y:800,dx:0,dy:-500,force:1190,damage:3});
  owner.accept(hit,100);prediction.accept(hit,100);peer.accept({...hit,myId:"b"},100);
  const expected={...hit.players[0],counters:{}};
  for(let tick=1;tick<=16;tick++){
    stepPlayer(expected,{},[]);
    const at=100+tick*25;
    const seenBySelf=owner.sample(at,prediction.sample(at)).players[0];
    const seenByPeer=peer.sample(at).players[0];
    for(const p of [seenBySelf,seenByPeer]){
      assert.ok(Math.abs(p.x-expected.x)<1e-6);
      assert.ok(Math.abs(p.y-expected.y)<1e-6);
      assert.equal(p.damage,3);assert.equal(p.lives,3);
    }
  }
  assert.ok(expected.x>700&&expected.y<710);
});

test("local and remote knockouts use the confirmed trajectory, with no platform landing or weapon preview",()=>{
  const draw=createPresentation();
  const room=next();draw.accept(room,0);draw.sample(0);
  const launched=structuredClone(room);launched.time+=100;
  for(const p of launched.players)Object.assign(p,{damage:DAMAGE_LIMIT,koTime:KO_DURATION,x:200,y:240,
    dx:p.id==="a"?1350:-1350,dy:200,ground:false,flipSeq:2,flipTime:.3});
  draw.accept(launched,100);
  const keys={shot:1,bomb:1,fire:true,clientAt:110};
  const stale={x:400,y:266,dx:0,dy:0,ground:true,flipTime:.4};
  const frame=draw.sample(300,stale,keys);
  for(const p of frame.players){
    const expected=knockoutPose(launched.players.find(actor=>actor.id===p.id),.2);
    assert.deepEqual([p.x,p.y,p.dy],[expected.x,expected.y,expected.dy]);
    assert.equal(p.ground,false);
    assert.equal(p.flipTime,0);
    assert.equal(p.damage,DAMAGE_LIMIT);
    assert.equal(p.lives,3);
  }
  assert.deepEqual(frame.shots,[]);assert.deepEqual(frame.bombs,[]);
  const late=draw.sample(900,stale,keys);
  assert.ok(late.players.every(p=>p.lives===3&&p.damage===DAMAGE_LIMIT&&p.koTime===0));
  assert.deepEqual(late.bombs,[]);assert.deepEqual(late.shots,[]);
});

test("a packet spanning launch and respawn replays one short afterimage while the actual new life stays at spawn",()=>{
  const draw=createPresentation();const idle=next();draw.accept(idle,0);
  const after=next();after.phase="result";after.time+=650;
  Object.assign(after.players[1],{x:700,y:154,lives:2,damage:0,koTime:0});
  after.bursts=[{id:202,actor:"b",kind:"knockout",x:975,y:442,dx:1300,dy:-260,life:.35,at:1010}];
  draw.accept(after,650);
  const first=draw.sample(650),nextFrame=draw.sample(700);
  assert.equal(first.launchEchoes.length,1);
  assert.equal(first.launchEchoes[0].x,975);
  assert.equal(nextFrame.launchEchoes[0].x,1040);
  assert.equal(nextFrame.players[1].x,700);
  assert.equal(nextFrame.players[1].lives,2);
  assert.equal(draw.sample(910).launchEchoes.length,0);
  const duplicate=structuredClone(after);duplicate.time+=2000;draw.accept(duplicate,2650);
  assert.equal(draw.sample(2650).launchEchoes.length,0);
  assert.equal(draw.sample(2650).bursts.length,0);
});

test("health bars over players stay upright and reduced motion preserves them while removing launch streaks and tilt",()=>{
  const state=next();
  Object.assign(state.players[0],{damage:DAMAGE_LIMIT,knockout:true,koTime:.35,dx:1350,dy:-220,x:1080,y:140});
  Object.assign(state.players[1],{damage:1,x:95,y:224});
  state.bursts=[{kind:"knockout",id:1,actor:"a",x:990,y:154,dx:1350,dy:-260,life:.9}];
  state.launchEchoes=[{x:100,y:224,dx:-1350,dy:-240,color:"#ff7744",opacity:.2}];
  function render(reduced){
    let angle=0;const saved=[],rotations=[],labels=[],cells=[];
    const c={clearRect(){},save(){saved.push(angle);},restore(){angle=saved.pop();},scale(){},translate(){},
      rotate(n){angle+=n;rotations.push(n);},fillRect(x,y,w,h){if(w===6&&h===4)cells.push([this.fillStyle,x,y,angle]);},fillText(text,x){labels.push([text,x,angle]);}};
    objects(c,state,0,"a",0,reduced);
    return {rotations,labels,cells};
  }
  const animated=render(false),still=render(true);
  assert.ok(animated.rotations.length>=3);assert.equal(still.rotations.length,0);
  assert.deepEqual(animated.labels,still.labels);
  assert.deepEqual(still.labels,[["YOU",1080,0]]);
  assert.deepEqual(animated.cells,still.cells);
  const bar=x=>still.cells.filter(([,cx])=>Math.abs(cx-x)<30);
  assert.equal(bar(1046).length,6);assert.ok(bar(1046).every(([color,,,angle])=>color==="#9a96a3"&&angle===0));
  assert.deepEqual(bar(95).map(([color])=>color==="#e8212b"),[true,true,true,true,true,false]);
});

test("a confirmed input link allows one late weapon preview and remote motion while a host snapshot is in flight",()=>{
  const draw=createPresentation(),room=next();
  room.players[1].dx=244;
  draw.accept(room,0);draw.sample(0);
  draw.link(300,true);draw.link(620,true);
  const before=draw.sample(690),keys={shot:1,bomb:1,clientAt:700};
  const launched=draw.sample(710,null,keys),following=draw.sample(785,null,keys);
  assert.ok(following.players[1].x>before.players[1].x+20);
  assert.equal(launched.shots.length,1);assert.equal(launched.bombs.length,1);
  assert.equal(following.shots.length,1);assert.equal(following.bombs.length,1);
  assert.deepEqual(launched.bursts,[]);assert.deepEqual(room.bombs,[]);
  draw.link(800,false);draw.link(1150,true);
  assert.equal(draw.sample(1190,null,{shot:2,bomb:2,clientAt:1190}).players[1].x,draw.sample(800).players[1].x);
  assert.equal(draw.sample(1220,null,{shot:2,bomb:2,clientAt:1190}).shots.length,0);
});
