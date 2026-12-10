import test from "node:test";
import assert from "node:assert/strict";
import {emptyRoom,enter,advance,layout,view,colors,STEP,WIDTH,RAY_DAMAGE,RAY_SHOTS,SWORD_BASE,SWORD_GROWTH,SWORD_CHARGE,
  GRENADES_PER_LIFE,GRENADE_DAMAGE,landingY,swordDamage} from "./arena.mjs";
import {FIRST_DROP_MS,DROP_LIFE_MS,dropClass} from "./drops.mjs";
import {cutSpan,inCut} from "./cut-shape.mjs";

const map={id:"flat",tiles:[{id:"web-1",x:0,y:300,w:1100,h:40},{id:"web-2",x:0,y:160,w:1100,h:20}],scene:{version:2,height:600}};
function room(){
  const r=emptyRoom(1000,map);
  const a=enter(r,"a",colors[0],"a",1000),b=enter(r,"b",colors[1],"b",1000);
  r.phase="fight";
  Object.assign(a,{x:200,y:288,face:1,shield:0,ground:true});Object.assign(b,{x:600,y:288,face:-1,shield:0,ground:true});
  return {r,a,b};
}
const tick=(r,keys={},n=1,who="a")=>{for(let i=0;i<n;i++){r.people[who].input={...r.people[who].input,...keys};r.people[who].seen=r.time+STEP*1000;advance(r,r.time+STEP*1000);}};

test("the first drops fall 20 s in, one weapon and one potion, and land on a platform",()=>{
  const {r}=room();
  tick(r,{},Math.round((FIRST_DROP_MS-500)/1000/STEP));
  assert.equal(r.drops.length,0);
  tick(r,{},Math.round(1000/1000/STEP));
  assert.deepEqual(r.drops.map(d=>dropClass(d.kind)).sort(),["potion","weapon"]);
  assert.ok(r.bursts.some(e=>e.kind==="drop"));
  tick(r,{},Math.round(1.5/STEP));
  for(const d of r.drops){assert.ok(d.landed);assert.ok([300-12,160-12,300,160].includes(Math.round(d.y))||Number.isFinite(landingY(layout(r),d.x,d.y-1,d.y+1,8)));}
});

test("the next weapon comes 20 s after the last one is taken; one nobody takes goes after 30 s",()=>{
  const {r,a}=room();
  r.nextDrop={weapon:r.time,potion:Infinity};
  tick(r,{},Math.round(2/STEP));
  const d=r.drops[0];assert.ok(d.landed);
  Object.assign(a,{x:d.x,y:d.y});tick(r);
  assert.equal(r.drops.length,0,"taken");
  tick(r,{},Math.round(19/STEP));
  assert.equal(r.drops.length,0,"nothing new for 20 s");
  tick(r,{},Math.round(1.5/STEP));
  assert.equal(r.drops.length,1,"then the next one falls");
  const second=r.drops[0];
  tick(r,{},Math.round(2/STEP));
  assert.equal(second.until-r.time>DROP_LIFE_MS-3000,true,"it stays for 30 s after landing");
  second.until=r.time+100;second.x=a.x>550?60:1040;   // let its time run out, away from the player
  tick(r,{},Math.round(.5/STEP));
  assert.ok(!r.drops.includes(second),"left alone, it goes");
  assert.ok(r.nextDrop.weapon>r.time+19000,"and the next one is 20 s away again");
});

test("a drop lands a short run from the nearest player: not at their feet, not across the page",()=>{
  const map2={id:"tall",tiles:Array.from({length:14},(_,i)=>({id:"web-"+(i+1),x:(i%2)*500+50,y:150+i*180,w:450,h:30})),scene:{version:2,height:2800}};
  const r=emptyRoom(1000,map2);const a=enter(r,"a",colors[0],"a",1000);
  Object.assign(a,{x:270,y:map2.tiles[0].y-12,ground:true});
  for(let i=0;i<12;i++){
    r.drops=[];r.nextDrop={weapon:r.time,potion:Infinity};r.serial+=7;
    a.input={};a.seen=r.time+25;advance(r,r.time+25);
    const d=r.drops[0];assert.ok(d);
    const run=Math.abs(a.x-d.x)+Math.max(0,a.y-d.ty)*1.8+Math.max(0,d.ty-a.y)*.6;
    assert.ok(run>=200&&run<=700,"run "+Math.round(run));
  }
});

test("the ray goes right through everyone to the edge of the map, two cells each, and burns one straight trench",()=>{
  const {r,a,b}=room();
  const c=enter(r,"c",colors[2],"c",r.time);Object.assign(c,{x:900,y:288,shield:0,ground:true,lives:3});
  Object.assign(a,{weapon:"ray",ammo:RAY_SHOTS});
  tick(r,{shot:1});
  assert.equal(b.damage,RAY_DAMAGE);assert.equal(c.damage,RAY_DAMAGE);
  assert.equal(a.ammo,RAY_SHOTS-1);assert.ok(a.force<0,"the shooter steps back");
  const trench=r.craters.find(k=>k.kind==="line");
  assert.ok(trench&&trench.x2>WIDTH);
  assert.ok(inCut(trench,700,trench.y));
  // two seconds of cooldown
  tick(r,{shot:2},Math.round(1/STEP));assert.equal(a.ammo,RAY_SHOTS-1);
  tick(r,{},Math.round(1.1/STEP));tick(r,{shot:3});assert.equal(a.ammo,RAY_SHOTS-2);
});

test("guns run out after 5 shots and the pistol comes back",()=>{
  const {r,a}=room();
  Object.assign(a,{weapon:"ray",ammo:1});
  tick(r,{shot:1});
  assert.equal(a.weapon,null);
});

test("the big ball goes off like a bomb at the page's edge and splits into small balls that sting",()=>{
  const {r,a,b}=room();
  Object.assign(a,{weapon:"ball",ammo:5,face:-1,x:300});Object.assign(b,{x:120,y:288});
  tick(r,{shot:1});
  assert.equal(r.balls.length,1);
  tick(r,{},Math.round(.4/STEP));
  assert.equal(b.damage>=GRENADE_DAMAGE,true,"the ball hits b and blasts");
  assert.ok(r.craters.some(k=>k.kind===undefined));
  assert.ok(r.balls.some(x=>!x.big));
  tick(r,{},Math.round(4/STEP));
  assert.equal(r.balls.length,0,"each small ball bounces once and pops");
});

test("the sword grows while J is held, keeps its length on release, and swings a fan that cuts the page",()=>{
  const {r,a,b}=room();
  Object.assign(a,{weapon:"sword",ammo:3});Object.assign(b,{x:290,y:288});
  tick(r,{shot:1,fire:true});
  assert.ok(a.charging);
  tick(r,{fire:true},Math.round(SWORD_CHARGE/STEP)+2);
  assert.equal(a.charge,1);
  tick(r,{fire:false});
  assert.equal(a.charging,false);assert.equal(a.blade,SWORD_BASE+SWORD_GROWTH);
  tick(r,{shot:2,fire:true});
  assert.equal(b.damage,swordDamage(SWORD_BASE+SWORD_GROWTH));assert.equal(b.damage,3);
  assert.equal(a.ammo,2);assert.equal(a.blade,0);
  const fan=r.craters.find(k=>k.kind==="fan");assert.ok(fan);
  assert.ok(cutSpan(fan,fan.x+fan.r*.6));
});

test("moving or being hit drops the sword's charge",()=>{
  const {r,a}=room();
  Object.assign(a,{weapon:"sword",ammo:3});
  tick(r,{shot:1,fire:true});tick(r,{fire:true},20);
  tick(r,{fire:true,right:true});
  assert.equal(a.charging,false);assert.equal(a.charge,0);assert.equal(a.blade,0);
});

test("the bomb upgrade turns this life's bombs into ones that go off three times; the next life has plain bombs",()=>{
  const {r,a}=room();
  a.mega=a.grenades;
  tick(r,{bomb:1});
  assert.equal(r.bombs[0].mega,2);
  let blasts=0;const seen=new Set();
  for(let i=0;i<Math.round(4/STEP);i++){tick(r);for(const e of r.bursts)if(e.kind==="blast"&&!seen.has(e.id)){seen.add(e.id);blasts++;}}
  assert.equal(blasts,3);
  a.y=2000;tick(r,{},2);
  assert.equal(a.mega,0);assert.equal(a.grenades,GRENADES_PER_LIFE);
});

test("a potion gives back three cells, and can be taken at full health",()=>{
  const {r,a}=room();
  a.damage=4;r.drops=[{id:99,kind:"potion",x:a.x,y:a.y,landed:true,until:r.time+9e9}];
  tick(r);assert.equal(a.damage,1);
  r.drops=[{id:98,kind:"potion",x:a.x,y:a.y,landed:true,until:r.time+9e9}];
  tick(r);assert.equal(a.damage,0);assert.ok(!r.drops.some(d=>d.id===98));
});

test("drops fall in the warm-up too; a second player joining clears the page, the drops and the weapons",()=>{
  const r=emptyRoom(1000,map);const a=enter(r,"a",colors[0],"a",1000);
  Object.assign(a,{weapon:"ray",ammo:3});
  r.craters.push({x:400,y:300,r:85});r.nextDrop={weapon:r.time,potion:r.time};
  a.input={};a.seen=r.time+1000;advance(r,r.time+1000);
  assert.ok(r.drops.length>0);
  enter(r,"b",colors[1],"b",r.time);r.people.b.seen=r.time+50;a.seen=r.time+50;
  advance(r,r.time+50);
  assert.equal(r.phase,"countdown");
  assert.deepEqual(r.craters,[]);assert.deepEqual(r.drops,[]);assert.equal(a.weapon,null);
  assert.ok(r.nextDrop.weapon>=r.time+FIRST_DROP_MS-100);
  const v=view(r,"a");assert.deepEqual(v.drops,[]);assert.equal(v.players[0].weapon,null);
});

// ---- the same weapons on a real imported page --------------------------------------
import bearMap from "../editions/mdn-bears/map.json" with {type:"json"};

test("on a real page the ray's trench and the sword's fan cut the platforms they cross",()=>{
  const r=emptyRoom(1000,bearMap);
  const a=enter(r,"a",colors[0],"a",1000);
  r.phase="fight";
  // a heading on the page, with the beam crossing it from the left
  const floor=layout(r).find(t=>t.id==="web-2");
  Object.assign(a,{x:floor.x-80,y:floor.y+30+15,face:1,shield:0,ground:false,weapon:"ray",ammo:5});
  assert.ok(!layout(r).some(t=>t.columns),"the page is whole to begin with");
  a.input={shot:1};a.seen=r.time+25;advance(r,r.time+25);
  const trench=r.craters.find(k=>k.kind==="line");
  assert.ok(trench,"a straight trench is cut");
  // the trench eats into the page's material, and the page still lays out
  assert.ok(layout(r).some(t=>t.columns),"material is taken out along the beam");
  assert.ok(layout(r).length>10);
  // a sword fan on the same page
  r.phase="fight";   // with one player the round ends after each step
  Object.assign(a,{weapon:"sword",ammo:3,blade:130,x:floor.x+40,y:floor.y+200,gun:0,ground:true});
  a.input={shot:2};a.seen=r.time+25;advance(r,r.time+25);
  const fan=r.craters.find(k=>k.kind==="fan");
  assert.ok(fan&&fan.r>100);
  // the fan opens a gap above and in front of the swing
  assert.ok(inCut(fan,fan.x+40,fan.y-40));
  assert.ok(layout(r).length>10);
});

test("a room saved before the new weapons existed can still fire them",()=>{
  const {r,a}=room();
  delete r.beams;delete r.balls;delete r.slashes;delete r.drops;delete r.nextDrop;
  Object.assign(a,{weapon:"ray",ammo:5});
  tick(r,{shot:1});
  assert.equal(a.ammo,4);assert.equal(r.beams.length,1);
  Object.assign(a,{weapon:"ball",ammo:5,gun:0});tick(r,{shot:2});assert.equal(r.balls.length,1);
  Object.assign(a,{weapon:"sword",ammo:3,blade:60});tick(r,{shot:3});assert.equal(r.slashes.length,1);
});

import {cutGapsAtY} from "./cut-shape.mjs";
test("after a full sword swing the ground behind stays, and walking through the cut never gets stuck",()=>{
  const {r,a,b}=room();
  Object.assign(b,{x:1000});
  Object.assign(a,{x:400,weapon:"sword",ammo:3,blade:SWORD_BASE+SWORD_GROWTH});
  tick(r,{shot:1});
  const fan=r.craters.find(k=>k.kind==="fan");assert.ok(fan);
  // the floor behind the swing is untouched, in physics and in the drawn edge
  assert.equal(landingY(layout(r),300,270,300,9),288);
  const gaps=cutGapsAtY(fan,300,0,1100);
  assert.ok(gaps.every(([l])=>l>fan.x-5),"the drawn edge is only cut in front: "+JSON.stringify(gaps));
  // walk right through it and back
  const xs=[];
  r.phase="fight";tick(r,{right:true,shot:1},Math.round(1.5/STEP));xs.push(a.x);
  r.phase="fight";tick(r,{right:false,left:true},Math.round(2.5/STEP));xs.push(a.x);
  assert.ok(xs[0]>560,"walked on past the cut: "+xs[0]);
  assert.ok(xs[1]<xs[0]-300,"and back again: "+xs[1]);
});

test("swinging the sword in the air turns a whole circle: it hits behind as well, and cuts a round hole",()=>{
  const {r,a,b}=room();
  Object.assign(a,{x:400,y:200,ground:false,dy:0,weapon:"sword",ammo:3,blade:SWORD_BASE+SWORD_GROWTH,face:1});
  Object.assign(b,{x:330,y:210,ground:false});   // behind the swing
  tick(r,{shot:1});
  assert.equal(b.damage,3);
  const hole=r.craters.at(-1);
  assert.equal(hole.kind,undefined);assert.ok(hole.r>=SWORD_BASE+SWORD_GROWTH);
  assert.ok(r.slashes.at(-1).spin);
  assert.equal(a.ammo,2);
});
