import test from "node:test";
import assert from "node:assert/strict";
import {emptyRoom,enter,advance,view,colors,layout,HEIGHT,landingY,FLIP_DURATION,CRATER_RADIUS} from "./arena.mjs";
import {joinRoom,runFrame,leaveRoom,snapshot} from "./room.mjs";
test("eight seats, cross-account room, reconnect fencing and host handover",()=>{
 let record=null;
 for(let i=0;i<8;i++)record=joinRoom(record,"player"+i,colors[i],"session"+i,1000+i);
 assert.equal(joinRoom(record,"extra",colors[0],"extra-seat",1020),undefined);
 record=runFrame(record,"player0","session0",1300,[]);
 record=runFrame(record,"player0","session0",6500,[]);
 assert.equal(snapshot(record,"player0").players.length,8);
 assert.equal(snapshot(record,"player1").phase,"fight");
 record=joinRoom(record,"player2",colors[5],"reconnected",6600);
 assert.equal(leaveRoom(record,"player2","session2",6700),undefined);
 assert.equal(runFrame(record,"player1","session1",6700,[]),undefined);
 record=runFrame(record,"player1","session1",9600,[]);
 assert.equal(record.host,"player1");
 record=leaveRoom(record,"player0","session0",9700);
 record=joinRoom(record,"late",colors[3],"late-seat",9800);
 assert.equal(snapshot(record,"late").players.find(p=>p.id==="late").lives,0);
});
test("rejoining clients receive the same circular hole and collision surface",()=>{
 let rec=joinRoom(null,"a",colors[0],"sa",1000);rec=joinRoom(rec,"b",colors[1],"sb",1010);
 rec=runFrame(rec,"a","sa",1020,[]);   // the second player's arrival starts the countdown on a fresh page
 const r=JSON.parse(rec.state);r.bombs.push({id:9,owner:"a",x:185,y:261,vx:0,vy:0,fuse:.02});rec.state=JSON.stringify(r);
 rec=runFrame(rec,"a","sa",1100,[]);
 const first=snapshot(rec,"a");
 assert.equal(first.craters.length,1);
 assert.equal(first.craters[0].y,261);
 rec=joinRoom(rec,"b",colors[1],"replacement",1100);
 const second=snapshot(rec,"b");assert.deepEqual(second.craters,first.craters);
 assert.equal(landingY(layout(first),185,250,350,9),landingY(layout(second),185,250,350,9));
});
function fight(){
  const room=emptyRoom(1000);enter(room,"a",colors[0],"a",1000);enter(room,"b",colors[1],"b",1000);
  room.phase="fight";for(const p of Object.values(room.people))p.shield=0;return room;
}
test("pistol pushes the target but leaves the article platform intact",()=>{
  const r=fight();Object.assign(r.people.a,{x:190,y:266,input:{shot:1},face:1});Object.assign(r.people.b,{x:240,y:266});
  advance(r,1200);assert.ok(r.people.b.x>240);assert.deepEqual(r.broken,[]);assert.deepEqual(r.craters,[]);
});
test("bomb cuts a bowl, throws its owner, and preserves both article edges and the fixed recovery route",()=>{
  const r=fight();Object.assign(r.people.a,{x:148,y:266});Object.assign(r.people.b,{x:233,y:266});
  r.bombs.push({id:12,owner:"a",x:184,y:261,vx:0,vy:0,fuse:.02});advance(r,1050);
  assert.deepEqual(r.broken,[]);assert.equal(r.craters.length,1);assert.ok(r.people.a.force<0);assert.ok(r.people.b.force>0);
  assert.ok(layout(r).some(t=>t.id==="west"));
  Object.assign(r.people.a,{x:137,y:250,dy:180,force:0});for(let n=0;n<40;n++)advance(r,r.time+25);
  const supports=layout(r);
 const bottom=landingY(supports,137,250,350,9);
 assert.ok(bottom>320&&bottom<340);assert.equal(r.people.a.y,bottom);assert.equal(r.people.a.ground,true);
 assert.equal(landingY(supports,80,250,350,9),266);
 assert.equal(landingY(supports,392,250,350,9),266);
 assert.equal(landingY(supports,180,400,460,9),437);
  const watcher=enter(r,"c",colors[2],"c",r.time);assert.equal(watcher.lives,0);assert.equal(r.craters.length,1);
});
test("ring-out spends one life, last survivor wins, reset restores articles and spectators",()=>{
  const r=fight();enter(r,"c",colors[2],"c",1000);r.broken.push("wire");r.craters.push({x:180,y:262,r:60});r.people.b.lives=2;r.people.b.y=HEIGHT+120;advance(r,1050);
  assert.equal(r.people.b.lives,1);assert.ok(r.people.b.shield>0);r.people.b.y=HEIGHT+120;advance(r,1100);
  assert.equal(r.phase,"result");assert.equal(r.winner,"a");advance(r,6800);assert.equal(r.round,2);assert.deepEqual(r.broken,[]);assert.deepEqual(r.craters,[]);assert.ok(r.people.c.lives>0);
});

test("two input edges between host frames preserve a short tap and acknowledge its release",()=>{
  let record=joinRoom(null,"a",colors[0],"seat-a",1000);
  const packet={id:"a",seat:"seat-a",serial:2,seen:1060,
    edges:[
      {serial:1,seen:1045,input:JSON.stringify({right:true,jump:1,clientAt:20})},
      {serial:2,seen:1048,input:JSON.stringify({right:false,jump:1,clientAt:23})}
    ]};
  packet.input=packet.edges[1].input;
  const before=snapshot(record,"a").players[0];
  record=runFrame(record,"a","seat-a",1100,[packet]);
  const after=snapshot(record,"a").players[0];
  assert.ok(after.x>before.x);
  assert.ok(after.y<before.y);
  assert.equal(after.dx,0);
  assert.equal(after.clientAt,23);
  record=runFrame(record,"a","seat-a",1200,[packet]);
  assert.equal(snapshot(record,"a").players[0].x,after.x);
});

test("a fresh host heartbeat replays an 875 ms gap including a short unconsumed press",()=>{
  const initial=joinRoom(null,"a",colors[0],"seat",1000);
  const start=snapshot(initial,"a").players[0];
  const press={serial:1,seen:1040,input:JSON.stringify({right:true,jump:1,shot:1,clientAt:40})};
  const release={serial:2,seen:1060,input:JSON.stringify({right:false,jump:1,shot:1,clientAt:60})};
  const heartbeat={id:"a",seat:"seat",serial:3,seen:1875,input:release.input,edges:[press,release]};
  const delayed=runFrame(initial,"a","seat",1875,[heartbeat]);
  const after=snapshot(delayed,"a").players[0];
  assert.ok(Math.abs(after.x-start.x-6.1)<1e-8);
  assert.equal(after.inputWorldAt,1075);
  assert.equal(after.heading,0);
  assert.equal(JSON.parse(delayed.state).serial,1);
  assert.equal(snapshot(delayed,"a").shots.length,0,"the shot already finished its flight");
  assert.ok(Math.abs(start.shield-after.shield-.875)<1e-8);
  const duplicate=runFrame(delayed,"a","seat",1900,[heartbeat]);
  assert.equal(JSON.parse(duplicate.state).serial,1);

  const held={...heartbeat,input:press.input,edges:[press]};
  const carried=JSON.parse(runFrame(initial,"a","seat",1875,[held]).state).people.a;
  assert.ok(Math.abs(carried.x-start.x-34*6.1)<1e-8);
  assert.equal(carried.seen,1875);
  assert.equal(carried.inputWorldAt,1050);

  // The wire retains key changes and the latest heartbeat, not each intermediate renewal.
  const lateRelease={...release,seen:1780};
  const released=JSON.parse(runFrame(initial,"a","seat",1875,
    [{...heartbeat,edges:[press,lateRelease]}]).state).people.a;
  assert.ok(Math.abs(released.x-start.x-30*6.1)<1e-8);
  assert.equal(released.heading,0);
  assert.equal(released.inputWorldAt,1800);
});

test("suspension, takeover and stale or mismatched seats retain the shorter budget",()=>{
  const initial=joinRoom(null,"a",colors[0],"seat",1000);
  const start=snapshot(initial,"a").players[0];
  const press={serial:1,seen:1040,input:JSON.stringify({right:true,jump:1,shot:1,bomb:1,clientAt:40})};
  const release={serial:2,seen:1060,input:JSON.stringify({right:false,jump:1,shot:1,bomb:1,clientAt:60})};
  const packet={id:"a",seat:"seat",serial:3,input:release.input,edges:[press,release]};
  for(const [record,now,seen,seat] of [
    [initial,2375,2375,"seat"],[{...initial,host:"gone"},1875,1875,"seat"],
    [initial,1875,1875,"other"],[initial,1875,1375,"seat"]
  ]){
    const next=runFrame(record,"a","seat",now,[{...packet,seat,seen}]);
    const player=snapshot(next,"a").players[0];
    assert.equal(player.x,start.x);
    assert.equal(player.y,start.y);
    assert.equal(player.grenades,start.grenades);
    assert.equal(JSON.parse(next.state).serial,0);
    assert.ok(Math.abs(start.shield-player.shield-.65)<1e-8);
  }
  // A new action after an expired one still fires exactly once.
  const current={serial:3,seen:2360,input:JSON.stringify({shot:2,jump:1,bomb:1,clientAt:1360})};
  const next=runFrame(initial,"a","seat",2375,[{...packet,...current,edges:[press,release,current]}]);
  assert.equal(JSON.parse(next.state).serial,1);
  assert.equal(snapshot(next,"a").shots.length,1);
});

test("overlapping circles tunnel through a card; unaffected roofs and platforms still carry the player",()=>{
 const room=fight();
 room.craters=[{x:200,y:260,r:60},{x:205,y:334,r:52}];
 const solids=layout(room);
 assert.equal(landingY(solids,200,246,435,5),Infinity);
 assert.equal(landingY(solids,200,246,470,5),437);
 assert.equal(landingY(solids,320,245,350,5),266);
 room.craters=[{x:220,y:304,r:28}];
 assert.equal(landingY(layout(room),220,250,350,2),266);
 const caveFloor=landingY(layout(room),220,304,350,2);
 assert.ok(caveFloor>331&&caveFloor<=332);
 room.craters=[{x:416,y:340,r:60}];
 assert.ok(landingY(layout(room),397,320,350,2)===Infinity);
 assert.ok(landingY(layout(room),440,330,420,2)>339);
 room.craters=[{x:420,y:154,r:100}];
 assert.equal(landingY(layout(room),420,130,225,5),Infinity);
 assert.equal(landingY(layout(room),610,130,200,5),154);
 delete room.craters;room.broken=["wire"];
 assert.equal(landingY(layout(room),220,250,350,5),Infinity);
});

test("a grenade passes through a previous hole and bounces on the surviving crater floor before its fuse expires",()=>{
 const room=fight(),x=185;
 room.craters=[{x,y:261,r:CRATER_RADIUS}];
 const floor=landingY(layout(room),x,250,350,4);
 assert.ok(floor>340&&floor<350);
 room.bombs.push({id:20,owner:"a",x,y:240,vx:0,vy:240});
 let flewBelowOriginalTop=false;
 for(let i=0;i<40&&room.bombs.length;i++){
   advance(room,room.time+25);
   if(room.bombs.length&&room.bombs[0].y>275){
     flewBelowOriginalTop=true;
     assert.equal(room.craters.length,1);
   }
 }
 assert.ok(flewBelowOriginalTop);
 assert.equal(room.bombs.length,0);
 assert.equal(room.craters.length,2);
 const impact=room.craters[1];
 assert.ok(Math.abs(impact.x-x)<=4);
 assert.ok(Math.abs(impact.y+5-floor)<1);
 assert.equal(impact.r,CRATER_RADIUS);
 assert.equal(landingY(layout(room),x,245,400,4),Infinity);
});

test("only a successful second jump starts a flip and it is visible to everyone",()=>{
 const room=fight(),p=room.people.a;
 p.input={jump:1,left:true};advance(room,1025);
 assert.equal(p.flipTime,0);
 p.input={jump:2,left:true};advance(room,1050);
 assert.equal(p.flipTime,FLIP_DURATION);assert.equal(p.flipDir,-1);assert.equal(p.flipSeq,2);
 for(const id of ["a","b"]){
   const seen=view(room,id).players.find(w=>w.id==="a");
   assert.equal(seen.flipDir,-1);assert.equal(seen.flipTime,p.flipTime);assert.equal(seen.flipSeq,2);
 }
 p.input={jump:3,right:true};advance(room,1075);
 assert.equal(p.flipSeq,2);assert.equal(p.flipDir,-1);assert.ok(p.flipTime<FLIP_DURATION);
});

test("walking off a ledge and using the remaining jump does not count as two jump presses",()=>{
 const room=fight(),p=room.people.a;
 Object.assign(p,{x:35,y:266,ground:true});advance(room,1025);
 assert.equal(p.jumps,1);assert.equal(p.ground,false);
 p.input={jump:1};advance(room,1050);
 assert.ok(p.dy<0);assert.equal(p.flipTime,0);
});

test("five fresh grenades per life, no sixth throw, and the fight refills only the respawned player",()=>{
  const room=fight(),thrower=room.people.a,other=room.people.b;
  assert.equal(thrower.grenades,5);
  Object.assign(thrower,{x:87,y:266,face:-1});
  other.grenades=2;
  for(let press=1;press<=6;press++){
    thrower.seen=room.time;
    thrower.input={bomb:press};
    advance(room,room.time+25);
    assert.equal(thrower.grenades,Math.max(0,5-press));
    assert.equal(room.bombs.length,press===6?0:1);
    // The throw leaves the left edge without hitting anything.
    for(let i=0;i<60;i++)advance(room,room.time+25);
    assert.deepEqual(room.bombs,[]);
    assert.deepEqual(room.craters,[]);
  }
  thrower.y=HEIGHT+120;
  advance(room,room.time+25);
  assert.equal(thrower.lives,2);
  assert.equal(thrower.grenades,5);
  assert.equal(other.grenades,2);
});
