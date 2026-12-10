import test from "node:test";
import assert from "node:assert/strict";
import {CAP,HEIGHT,colors,emptyRoom,landingY,layout,view} from "./arena.mjs";
import {createPrediction} from "./prediction.mjs";
import {joinRoom,leaveRoom,runFrame,snapshot} from "./room.mjs";

function page(id="article-map",top=201.75){
  return {
    id,title:"Article map",source:"https://example.test/articles",
    tiles:[
      {id:"feature",title:"Feature",x:100.25,y:top,w:120.5,h:84.75,fixed:false},
      {id:"links",title:"Links",x:600.5,y:155.25,w:250.5,h:48.25,fixed:false},
      {id:"footer",title:"Footer",x:50.5,y:490.75,w:980.25,h:39.5,fixed:true}
    ]
  };
}

const join=(record,id,map,t=1000,seat=id)=>joinRoom(record,id,colors[0],seat,t,map);

function editState(record,edit){
  const state=JSON.parse(record.state);
  edit(state);
  return {...record,state:JSON.stringify(state)};
}

function assertSupported(snap){
  const platforms=layout(snap);
  for(const player of snap.players){
    assert.equal(landingY(platforms,player.x,player.y,player.y+.25,9),player.y);
  }
}

test("eight players spawn at distinct supported points on a page with fractional card bounds",()=>{
  const map=page();
  let record=null;
  for(let i=0;i<CAP;i++)record=join(record,"p"+i,map,1000+i);
  const snap=snapshot(record,"p0",map),state=JSON.parse(record.state);
  assert.deepEqual(snap.map,map);
  assert.equal(state.mapId,map.id);
  assert.equal("map" in state,false);
  assert.equal(record.state.includes(map.source),false);
  assert.equal(record.state.includes(map.tiles[0].title),false);
  assert.equal(snap.players.length,CAP);
  assert.equal(new Set(snap.players.map(p=>[p.x,p.y].join(","))).size,CAP);
  assertSupported(snap);
  assert.equal(join(record,"ninth",map),undefined);
});

test("a bound room rejects missing and mismatched map descriptors on every room operation",()=>{
  const map=page(),record=join(null,"a",map);
  for(const invalid of [undefined,page("another-map")]){
    assert.throws(()=>join(record,"b",invalid));
    assert.throws(()=>runFrame(record,"a","a",1050,[],invalid));
    assert.throws(()=>leaveRoom(record,"a","a",1050,invalid));
    assert.throws(()=>snapshot(record,"a",invalid));
  }
});

test("craters and fractional last columns stay isolated even when unrelated rooms reuse a map id",()=>{
  const map=page(),other=page(map.id,230.25);
  const sameDamage={broken:[],craters:[{x:160,y:200,r:20}]};
  const check=(descriptor,top)=>{
    const surface=layout({...sameDamage,map:descriptor});
    // Query only the last half pixel of the tile, beyond the last complete column.
    assert.equal(landingY(surface,220.65,190,245,.02),top);
    return landingY(surface,160,190,245,.05);
  };
  assert.ok(check(map,201.75)>219);
  assert.equal(check(other,230.25),230.25);
  assert.ok(check(map,201.75)>219);
});

test("reconnect and host takeover retain the damaged map, and round/empty resets restore its geometry",()=>{
  const map=page(),core=map.tiles[0],x=core.x+core.w/2;
  let record=join(join(null,"a",map),"b",map,1001);
  record=runFrame(record,"a","a",1050,[],map);
  record=runFrame(record,"a","a",6500,[],map);
  assert.equal(snapshot(record,"a",map).phase,"fight");
  record=editState(record,r=>{
    r.bombs.push({id:21,owner:"a",x,y:core.y-5,vx:0,vy:0,fuse:.025});
  });
  record=runFrame(record,"a","a",6550,[],map);
  const first=snapshot(record,"a",map);
  assert.equal(first.craters.length,1);
  assert.equal(first.craters[0].y,core.y-5);
  assert.equal(first.bombs.length,0);
  const craterFloor=landingY(layout(first),x,core.y-1,core.y+core.h,9);
  assert.ok(craterFloor>core.y+40&&craterFloor<core.y+core.h);
  assert.equal(landingY(layout(first),core.x+.5,core.y-1,core.y+1,.2),Infinity);
  record=join(record,"b",map,6600,"second-connection");
  assert.deepEqual(snapshot(record,"b",map).craters,first.craters);
  assert.equal(snapshot(record,"b",map).players.length,2);
  assert.equal(runFrame(record,"b","b",9200,[],map),undefined);
  record=runFrame(record,"b","second-connection",9200,[],map);
  assert.equal(record.host,"b");
  assert.equal(landingY(layout(snapshot(record,"b",map)),x,core.y-1,core.y+core.h,9),craterFloor);

  record=editState(record,r=>Object.assign(r.people.a,{y:HEIGHT+125,lives:1}));
  record=runFrame(record,"b","second-connection",9250,[],map);
  const end=snapshot(record,"b",map);
  assert.equal(end.phase,"result");
  record=runFrame(record,"b","second-connection",end.endAt+25,[],map);
  const next=snapshot(record,"b",map);
  assert.equal(next.round,2);
  assert.deepEqual(next.craters,[]);
  assertSupported(next);
  assert.equal(landingY(layout(next),x,core.y-1,core.y+core.h,9),core.y);
  record=leaveRoom(record,"a","a",next.time+25,map);
  record=leaveRoom(record,"b","second-connection",next.time+50,map);
  assert.deepEqual(snapshot(record,"a",map).players,[]);
  assert.equal(JSON.parse(record.state).mapId,map.id);
  assertSupported(snapshot(join(record,"c",map,next.time+75),"c",map));
});

test("switching a map at the same simulation tick discards the previous predicted floor",()=>{
  const first=page(),second=page(first.id,260.75);
  const prediction=createPrediction();
  const makeSnapshot=map=>{
    const snap=view(emptyRoom(1000,map),"me",map);
    snap.players=[{id:"me",slot:0,color:colors[0],x:150,y:201.75,dx:0,dy:0,face:1,lives:3,ground:true}];
    return snap;
  };
  prediction.accept(makeSnapshot(first),100);
  assert.equal(prediction.sample(200).y,201.75);
  prediction.accept(makeSnapshot(second),200);
  assert.equal(prediction.sample(600).y,260.75);
});
