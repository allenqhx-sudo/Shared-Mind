import test from "node:test";
import assert from "node:assert/strict";
import {advance,colors,CRATER_RADIUS,emptyRoom,enter,landingY,layout,STEP,tiles,view,GRENADE_DAMAGE} from "./arena.mjs";
import {sweepTerrain} from "./terrain.mjs";

function edition(version){
  if(version==="builtin")return null;
  const map={id:"fixed-edition",tiles:tiles.map(t=>({...t}))};
  if(version!==0)map.scene={version,width:1100,height:580,nodes:[]};
  return map;
}

for(const [name,version] of [["built-in newspaper","builtin"],["tile-only edition",0],["cropped edition",1],["full-page edition",2]]){
  test(name+" lets a real K throw punch through its fixed masthead while retaining the surrounding paper",()=>{
    const map=edition(version),r=emptyRoom(1000,map);
    const a=enter(r,"a",colors[0],"tab",1000);
    Object.assign(a,{x:375,y:154,ground:true,face:1,shield:10});
    a.input={bomb:1};
    const before=layout(r),mast=before.find(t=>t.id==="mast"),wire=before.find(t=>t.id==="wire");
    for(let i=0;i<45&&!r.craters.length;i++)advance(r,r.time+25);
    assert.equal(r.craters.length,1);assert.equal(a.grenades,4);
    const hole=r.craters[0];
    assert.equal(hole.r,CRATER_RADIUS);assert.ok(Math.abs(hole.y-mast.y)<=6);
    assert.ok(hole.x>450&&hole.x<mast.x+mast.w);
    const surface=layout(view(r,"a"));
    assert.equal(landingY(surface,hole.x,150,225,9),Infinity);
    assert.equal(sweepTerrain(surface,hole.x,145,0,86,4,5),null);
    const lip=hole.x+CRATER_RADIUS+12;
    assert.equal(landingY(surface,lip,150,225,9),mast.y);
    assert.equal(surface.find(t=>t.id==="wire"),wire);
    assert.deepEqual(r.broken,[]);
    Object.assign(a,{x:hole.x,y:mast.y,ground:true,dy:0,force:0,input:{}});
    for(let i=0;i<17;i++)advance(r,r.time+STEP*1000);
    assert.ok(a.y>mast.y+mast.h);
  });
}

test("overlapping cuts join through a thick fixed card while solid side columns and a separate ledge remain",()=>{
  const thick={id:"thick",fixed:true,x:120,y:140,w:420,h:160};
  const far={id:"far",fixed:true,x:80,y:445,w:600,h:24};
  const map={id:"thick-edition",tiles:[thick,far]};
  const r=emptyRoom(1000,map),p=enter(r,"a",colors[0],"tab",1000);
  Object.assign(p,{x:150,y:140});
  r.craters=[{x:330,y:140,r:CRATER_RADIUS}];
  const floor=landingY(layout(r),330,130,305,4);
  assert.ok(floor>220&&floor<226);
  r.bombs=[{id:18,owner:"a",x:330,y:175,vx:0,vy:200}];
  for(let i=0;i<50&&r.bombs.length;i++)advance(r,r.time+25);
  assert.equal(r.craters.length,2);
  assert.ok(Math.abs(r.craters[1].y+5-floor)<1);
  const survived=layout(r);
  assert.equal(landingY(survived,330,130,485,9),far.y);
  assert.equal(landingY(survived,160,130,305,9),thick.y);
  assert.equal(landingY(survived,490,130,305,9),thick.y);
  assert.equal(survived.find(t=>t.id===far.id),far);
});

test("damaged stock spawn sites use surviving material, and a fully excavated edition accepts new seats aloft",()=>{
  const builtIn=emptyRoom(1000);
  builtIn.craters.push({x:375,y:154,r:CRATER_RADIUS});
  const changed=enter(builtIn,"a",colors[0],"a",1000);
  assert.notDeepEqual([changed.x,changed.y],[375,154]);
  assert.equal(changed.ground,true);
  assert.equal(landingY(layout(builtIn),changed.x,changed.y,changed.y+.2,9),changed.y);
  const undamaged=enter(builtIn,"b",colors[1],"b",1000);
  assert.deepEqual([undamaged.x,undamaged.y],[725,154]);
  for(const version of ["builtin",0,1,2]){
    const map=edition(version),r=emptyRoom(1000,map);
    for(const t of (map?.tiles??tiles)){
      const n=Math.ceil(t.w/64);
      for(let i=0;i<=n;i++)r.craters.push({x:t.x+t.w*i/n,y:t.y+t.h/2,r:CRATER_RADIUS});
    }
    const survivor=enter(r,"a",colors[0],"a",1000);
    assert.equal(landingY(layout(r),survivor.x,0,580,9),Infinity);
    assert.equal(survivor.ground,false);
    assert.equal(survivor.y,48);
    advance(r,1025);
    assert.ok(survivor.y>48);
  }
});

test("an airborne fuse expiring near an opponent cuts the visible sheet in both scene formats, including between distant platforms",()=>{
  for(const [version,y,expectPaper] of [[1,90,true],[2,90,true],[1,5,true],[2,5,true],
    [1,-120,false],[2,-120,false],[0,90,false],["builtin",90,false]]){
    const map=edition(version),r=emptyRoom(1000,map);
    const a=enter(r,"a",colors[0],"owner",1000),b=enter(r,"b",colors[1],"peer",1000);
    r.phase="fight";
    Object.assign(a,{x:50,y,ground:false,face:1,shield:0});
    Object.assign(b,{x:78,y,ground:false,shield:0});
    r.bombs=[{id:10,owner:a.id,x:75,y:y-15,vx:0,vy:0,fuse:STEP}];
    advance(r,r.time+STEP*1000);
    const blast=r.bursts.find(e=>e.kind==="blast");
    assert.ok(blast);
    assert.equal(b.damage,GRENADE_DAMAGE);
    const craters=expectPaper?[{x:blast.x,y:blast.y,r:CRATER_RADIUS}]:[];
    assert.deepEqual(view(r,"a").craters,craters);
    assert.deepEqual(view(r,"b").craters,craters);
    assert.deepEqual(layout(r),map?.tiles??tiles);
  }
});
