import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {advance,colors,emptyRoom,enter,GRENADE_FUSE,grenadeLaunch,layout,STEP,stepGrenade,view,worldHeight,GRENADE_DAMAGE} from "./arena.mjs";

const ticks=Math.round(GRENADE_FUSE/STEP);
const broad={id:"surface",x:0,y:650,w:1100,h:35};
const page=(tiles,height=3000)=>({id:"timed-paper",scene:{version:2,height,width:1100},tiles});

test("both directions visibly clear a nearby wall or opponent and wait the whole fuse in open air",()=>{
  for(const face of [-1,1]){
    const wall={id:"wall",x:face>0?517:479,y:400,w:4,h:290};
    const r=emptyRoom(1000,page([wall]));
    const a=enter(r,"a",colors[0],"a",1000),b=enter(r,"b",colors[1],"b",1000);
    r.phase="fight";
    Object.assign(a,{x:500,y:600,face,ground:false,shield:0,input:{bomb:1}});
    Object.assign(b,{x:500+face*30,y:600,ground:false,shield:0});
    const release=grenadeLaunch(a);let minY=release.y;
    for(let i=1;i<ticks;i++){
      advance(r,r.time+STEP*1000);
      assert.equal(r.bombs.length,1);minY=Math.min(minY,r.bombs[0].y);
      assert.deepEqual(r.craters,[]);assert.equal(r.bursts.length,0);
      assert.equal(b.damage,0);assert.equal(a.damage,0);
    }
    const last=r.bombs[0];assert.ok(last.fuse>0&&last.fuse<=STEP+.000001);
    advance(r,r.time+STEP*1000);
    assert.equal(r.bombs.length,0);assert.equal(r.craters.length,1);
    const blast=r.bursts.find(e=>e.kind==="blast");
    assert.ok(face*(blast.x-release.x)>300);
    assert.ok(minY<release.y-25&&blast.y>release.y+160);
    assert.equal(r.time-1000,950);
  }
});

test("descending grenades bounce, roll, and detonate near the platform only at fuse expiry",()=>{
  const r=emptyRoom(1000,page([broad]));
  const a=enter(r,"a",colors[0],"a",1000);
  Object.assign(a,{x:270,y:650,ground:true,face:1,input:{bomb:1}});
  let descending=false,bounced=false,rolled=false;
  for(let i=1;i<ticks;i++){
    advance(r,r.time+STEP*1000);
    const b=r.bombs[0];
    if(descending&&b.vy<0)bounced=true;
    descending ||= b.vy>0;rolled ||= b.rolling;
    assert.equal(r.craters.length,0);
  }
  assert.ok(bounced&&rolled);
  advance(r,r.time+STEP*1000);
  const [hole]=r.craters;assert.equal(hole.y,645);assert.equal(hole.r,85);
  assert.ok(hole.x-a.x>255&&hole.x-a.x<290);
});

test("a grenade can drop through previously cut material; crossing the top returns it to play, leaving a side or the bottom retires it",()=>{
  const thin={id:"card",x:100,y:200,w:300,h:12};
  const platforms=layout({map:page([thin]),craters:[{x:210,y:205,r:45}]});
  const falling={x:210,y:180,vx:0,vy:850,fuse:.5};
  const hole=stepGrenade(falling,STEP,platforms,3000);
  const intact=stepGrenade({...falling,x:310},STEP,platforms,3000);
  assert.ok(hole.y>195&&hole.vy>0);assert.equal(intact.y,195);assert.ok(intact.vy<0);
  let sky=grenadeLaunch({id:"one",x:20,y:12,face:1}),returned=false;
  for(let i=0;i<ticks;i++){sky=stepGrenade(sky,STEP,[],3000);returned ||= sky.y>0;}
  assert.ok(returned);assert.equal(sky.status,"detonated");
  for(const [x,y,vx,vy] of [[3,200,-320,-240],[1099,200,320,-240],[300,3002,0,320],[-5,200,320,-240]]){
    assert.equal(stepGrenade({x,y,vx,vy,fuse:.3},STEP,[],3000).status,"out");
  }
  const near=stepGrenade({x:1100,y:200,vx:320,vy:-240,fuse:.002},STEP,[],3000);
  assert.equal(near.status,"detonated");
  assert.ok(Math.abs(near.x-1100.64)<.00001);
});

test("the explosion affects players at expiry and their ordinary blast travel covers the field even at the outer rim",()=>{
  for(const distance of [10,135,144,147]){
    const r=emptyRoom(1000,page([broad]));
    const a=enter(r,"a",colors[0],"a",1000),b=enter(r,"b",colors[1],"b",1000);
    r.phase="fight";Object.assign(a,{x:225,y:650,shield:0});
    Object.assign(b,{x:275+distance,y:650,shield:0});
    r.bombs.push({id:1,owner:"a",x:275,y:635,vx:0,vy:-22,fuse:STEP});
    advance(r,1025);
    const hit=distance<145,initialX=b.x;let minY=b.y;
    assert.equal(b.damage,hit?GRENADE_DAMAGE:0);assert.equal(a.damage,GRENADE_DAMAGE);
    assert.equal(b.koTime,0);assert.equal(b.lives,3);
    for(const viewer of ["a","b"])assert.equal(view(r,viewer).players.find(p=>p.id==="b").force,b.force);
    for(let i=0;i<50;i++){advance(r,r.time+STEP*1000);minY=Math.min(minY,b.y);}
    if(hit){assert.ok(b.x-initialX>370&&b.x-initialX<550);assert.ok(650-minY>60);}
    else{assert.equal(b.x,initialX);assert.equal(minY,650);}
  }
});

test("each of the eight real bear-page opening seats has a readable timed throw across the newspaper",()=>{
  const map=JSON.parse(readFileSync(new URL("../editions/mdn-bears/map.json",import.meta.url)));
  for(let seat=0;seat<8;seat++){
    const r=emptyRoom(1000,map);
    for(let i=0;i<8;i++)enter(r,"p"+i,colors[i],"s"+i,1000);
    r.phase="fight";
    const actor=r.people["p"+seat],startX=actor.x,face=actor.face;
    let projection=grenadeLaunch(actor);
    const freeFlightRange=Math.abs(projection.x-startX)+Math.abs(projection.vx)*projection.fuse;
    for(let i=1;i<=ticks;i++){
      const now=r.time+STEP*1000,surface=layout(r);
      const keys={id:actor.id,seat:actor.seat,seen:now,serial:1,input:JSON.stringify({bomb:1})};
      advance(r,now,i===1?[keys]:[]);
      projection=stepGrenade(projection,STEP,surface,worldHeight(map));
      assert.equal(projection.status,i===ticks?"detonated":"flying");
      if(i<ticks){assert.equal(r.craters.length,0);assert.equal(r.bombs.length,1);}
    }
    const [crater]=r.craters;
    assert.deepEqual(crater,{x:projection.x,y:projection.y,r:85});
    assert.equal(r.bombs.length,0);
    const distance=(crater.x-startX)*face;
    assert.ok(distance>=200&&distance<=freeFlightRange+1e-6,`seat ${seat} travelled ${distance}`);
  }
});
