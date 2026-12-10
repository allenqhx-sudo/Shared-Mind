import test from "node:test";
import assert from "node:assert/strict";
import {createPrediction} from "./prediction.mjs";
import {createPresentation} from "./presentation.mjs";
import {runFrame,snapshot} from "./room.mjs";
import {emptyRoom,enter,advance,view,colors,knockoutPose,KO_DURATION,DAMAGE_LIMIT} from "./arena.mjs";

function setup(){
  const room=emptyRoom(1000), p=enter(room,"a",colors[0],"s",1000);
  const prediction=createPrediction(),accept=at=>prediction.accept(view(room,"a"),at);
  accept(100);
  const input=(at,keys)=>prediction.input({...keys,clientAt:at},at);
  let serial=0;
  const send=(now,at,keys)=>advance(room,now,[{id:"a",seat:"s",serial:++serial,seen:now,input:JSON.stringify({...keys,clientAt:at})}]);
  return {room,p,prediction,accept,input,send};
}

test("immediate movement, delayed echo, and release without another round trip",()=>{
  const {p,prediction,room,accept,input,send}=setup();
  const start=p.x;
  input(100,{right:true});
  assert.ok(prediction.sample(108).x>start);
  advance(room,1050); // Host still has no input.
  const preview=prediction.sample(150);accept(150);
  assert.equal(prediction.sample(150).x,preview.x);
  send(1075,100,{right:true});accept(175);
  assert.ok(prediction.sample(200).x>start+16);
  input(200,{right:false});
  const stopped=prediction.sample(225).x;
  assert.ok(Math.abs(prediction.sample(250).x-stopped)<1);
  assert.equal(view(room,"a").players[0].clientAt,100);
  assert.equal(view(room,"a").players[0].inputWorldAt,1075);
});

test("unacknowledged jumps replay once each; consumed jumps do not replay",()=>{
  const {prediction,accept,input,send}=setup();
  input(100,{jump:1}); assert.equal(prediction.sample(125).jumps,1);
  input(150,{jump:2}); assert.equal(prediction.sample(175).jumps,0);
  send(1050,100,{jump:1}); accept(180);
  assert.equal(prediction.sample(185).jumps,0);
  send(1100,150,{jump:2}); accept(230);
  assert.equal(prediction.sample(255).jumps,0);
  assert.ok(prediction.sample(255).dy<0);
});

test("breaking the supporting article, drops, and remote knockback share room physics",()=>{
  const {room,p,prediction,accept,input}=setup();
  Object.assign(p,{x:185,y:266,ground:true});
  room.time+=25; accept(125);
  input(126,{down:1});
  assert.ok(prediction.sample(175).y>266);
  room.broken.push("wire");
  Object.assign(p,{force:320,dy:-140,ground:false});
  room.time+=25; accept(200);
  const airborne=prediction.sample(250);
  assert.ok(airborne.x>p.x&&airborne.y<p.y);
  Object.assign(p,{force:0,dy:90,ground:false});
  room.time+=50; accept(260);
  assert.ok(prediction.sample(400).y>266);
});

test("bounded extrapolation, respawn, frozen result, and reset",()=>{
  const {room,p,prediction,accept,input}=setup();
  input(105,{right:true,jump:1});
  const after=prediction.sample(750);assert.equal(prediction.sample(800).x,after.x);
  Object.assign(p,{spawn:p.spawn+1,x:730,y:154,lives:2});room.time=1700;accept(820);
  const spawn=prediction.sample(820);assert.equal(spawn.x,730);assert.equal(spawn.y,154);
  assert.equal(prediction.sample(845).jumps,2);
  room.phase="result";room.time+=25;accept(855);input(860,{left:true,jump:2});
  assert.equal(prediction.sample(905).x,730);
  prediction.reset();assert.equal(prediction.sample(910),null);
});

test("300–440ms snapshot cadence stays responsive between packets, then freezes when updates stop",()=>{
  const {room,prediction,accept,input}=setup();
  advance(room,1375);accept(475);
  advance(room,1815);accept(915);
  input(916,{right:true});
  assert.ok(prediction.sample(1365).x>prediction.sample(1275).x+12);
  assert.equal(prediction.sample(1540).x,prediction.sample(1800).x);
});

test("a legacy visual-only snapshot still predicts finite positions",()=>{
  const prediction=createPrediction();
  prediction.accept({myId:"a",round:1,time:1000,phase:"lobby",broken:[],
    players:[{id:"a",slot:0,color:colors[0],x:375,y:154,face:1,ground:true,lives:3,grenades:2}]},100);
  prediction.input({jump:1,right:true},101);
  const p=prediction.sample(160);
  assert.ok(Number.isFinite(p.x)&&p.x>375&&Number.isFinite(p.y)&&p.y<154);
});

test("a fresh crater on the same room tick changes predicted footing and the second jump immediately flips",()=>{
 const {room,p,prediction,accept,input}=setup();
 Object.assign(p,{x:185,y:266,ground:true});
 room.time+=25;accept(125);
 room.craters.push({x:185,y:261,r:60});accept(126);
 const falling=prediction.sample(250);
 assert.ok(!falling.ground&&falling.y>270);
 Object.assign(p,{x:375,y:154,ground:true,jumps:2,dy:0,spawn:p.spawn+1});
 room.time+=200;accept(325);
 input(326,{jump:1,left:true});assert.equal(prediction.sample(340).flipTime,0);
 input(351,{jump:2,left:true});
 const flip=prediction.sample(370);assert.ok(flip.flipTime>0);assert.equal(flip.flipDir,-1);assert.equal(flip.flipSeq,2);
});

test("confirmed knockout ignores controls and footing; prediction stops at the endpoint without spending a stock",()=>{
  const {room,p,prediction,accept,input}=setup();
  input(104,{right:true,jump:1});
  Object.assign(p,{x:110,y:252,dx:1350,dy:180,koTime:KO_DURATION,damage:DAMAGE_LIMIT,
    flipTime:.3,ground:false,lives:3,grenades:4});
  room.time+=100;accept(200);
  input(201,{left:true,jump:2,down:1,shot:1,bomb:1,fire:true});
  const predicted=prediction.sample(450),expected=knockoutPose(p,.25);
  assert.equal(predicted.x,expected.x);
  assert.equal(predicted.y,expected.y);
  assert.equal(predicted.dy,expected.dy);
  assert.equal(predicted.ground,false);
  assert.equal(predicted.flipTime,0);
  assert.equal(predicted.grenades,4);
  assert.equal(predicted.lives,3);
  const endpoint=prediction.sample(1200);
  assert.equal(endpoint.koTime,0);
  assert.equal(endpoint.x,knockoutPose(p,10).x);
  assert.equal(endpoint.damage,DAMAGE_LIMIT);
  assert.equal(endpoint.lives,3);
  Object.assign(p,{x:375,y:154,dx:0,dy:0,koTime:0,damage:0,lives:2,spawn:p.spawn+1});
  room.time+=600;accept(1201);
  assert.equal(prediction.sample(1201).x,375);
  assert.equal(prediction.sample(1201).lives,2);
  assert.equal(prediction.sample(1201).damage,0);
});

test("late unconfirmed movement and release persist, while expired taps are not replayed",()=>{
  for(const right of [true,false]){
    const {room,p,prediction,accept,input}=setup();
    p.heading=right?0:1;
    p.input={right:!right};
    room.time+=25;accept(125);
    input(130,{right,jump:1,bomb:1});
    room.time+=75;
    accept(925); // A delayed state still describes the player before this input.
    const a=prediction.sample(1010),b=prediction.sample(1110);
    assert.equal(a.grenades,5);
    assert.equal(a.ground,true);
    if(right)assert.ok(a.x>p.x+100&&b.x>a.x+20);
    else assert.equal(b.x,a.x);
    // Receiving the real timestamp consumes the retained transition. It cannot
    // override a different authoritative heading after that confirmation.
    p.clientAt=130;p.inputWorldAt=room.time;p.heading=right?0:1;
    room.time+=50;accept(1150);
    const c=prediction.sample(1240),d=prediction.sample(1340);
    if(right)assert.equal(d.x,c.x);
    else assert.ok(d.x>c.x+20);
  }
});

test("acknowledged input writes bridge a delayed snapshot, but neither a disconnect nor a late write revives a frozen actor",()=>{
  const {prediction,input}=setup();
  input(110,{right:true});
  prediction.link(410,true);
  prediction.link(720,true);
  assert.ok(prediction.sample(900).x>prediction.sample(750).x+30);
  prediction.link(920,false);
  const stopped=prediction.sample(920).x;
  prediction.link(1000,true);
  assert.equal(prediction.sample(1040).x,stopped);
  const other=setup();
  other.input(110,{right:true});
  for(const t of [400,700,1000,1300])other.prediction.link(t,true);
  assert.equal(other.prediction.sample(1060).x,other.prediction.sample(1650).x);
});

test("a 900ms host transaction gap preserves both players' continuous walk through the next confirmed room frame",()=>{
  const map={id:"flat",tiles:[{id:"floor",x:0,y:300,w:1100,h:20}],scene:{version:2,height:600}};
  const start=100000,room=emptyRoom(start,map),ids=["self","peer"];
  ids.forEach((id,i)=>Object.assign(enter(room,id,colors[i],id,start),{x:300+30*i,y:300}));
  room.phase="fight";
  const {map:unused,...hot}=room;
  let record={state:JSON.stringify(hot),host:"self",at:start};
  const local=createPrediction(),screen=createPresentation(),rows=new Map();
  const keys={right:true,clientAt:20};
  function deliver(at){
    const state=snapshot(record,"self",map);
    local.accept(state,at);
    screen.accept(state,at);
  }
  deliver(0);
  let previous=[];
  for(let t=10;t<=1220;t+=10){
    if(t===20)local.input(keys,t);
    // Send the press and independent heartbeats over a 40ms one-way link.
    if([60,380,700,1020].includes(t))for(const id of ids){
      const edge={id,seat:id,input:JSON.stringify(keys),seen:start+t,serial:t};
      rows.set(id,{...edge,edges:rows.get(id)?.edges??[edge]});
    }
    if([100,420,740,1060].includes(t)){
      local.link(t,true);
      screen.link(t,true);
    }
    if([80,160,240,1140,1220].includes(t)){
      record=runFrame(record,"self","self",start+t,[...rows.values()],map);
      deliver(t);
    }
    const current=screen.sample(t,local.sample(t),keys).players;
    if(t>260)for(let i=0;i<ids.length;i++){
      const distance=current[i].x-previous[i].x;
      assert.ok(distance>2&&distance<3,`${ids[i]} moved ${distance}px in 10ms at ${t}ms`);
    }
    previous=current;
  }
});
