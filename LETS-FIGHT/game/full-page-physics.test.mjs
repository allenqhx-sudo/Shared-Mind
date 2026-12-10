import test from "node:test";
import assert from "node:assert/strict";
import { CAP, CRATER_RADIUS, HEIGHT, STEP, advance, grenadeLaunch, colors, emptyRoom, enter, landingY, layout, view, worldHeight } from "./arena.mjs";
import { createPrediction } from "./prediction.mjs";
import { createPresentation } from "./presentation.mjs";
import { joinRoom, runFrame, snapshot } from "./room.mjs";

const delta=STEP*1000;
const ledge=(id,x,y,w)=>({id,x,y,w,h:22,fixed:false});
function documentMap(){
  return {id:"long-document",scene:{
    version:2,width:1100,height:2350,scale:1,offsetX:0,offsetY:0,
    nodes:[{kind:"image",tag:"img",x:0,y:1020,w:240,h:350}]
  },tiles:[
    ledge("intro",80,120,240),ledge("sidebar",400,196,180),ledge("picture",0,1020,240),
    ledge("caption",300,850,220),ledge("article",240,1488,420),ledge("credit",250,2170,420)
  ]};
}
function openRoom(map,seats=CAP){
  let time=1000,record=null,serial=0;
  for(let slot=0;slot<seats;slot++){
    const id="p"+slot;
    record=joinRoom(record,id,colors[slot],id,time,map);
  }
  record=runFrame(record,"p0","p0",time+=5500,[],map);
  const read=id=>snapshot(record,id,map);
  return {
    read, me:()=>read("p0").players.find(p=>p.id==="p0"),
    tick(keys={}){
      time+=delta;
      record=runFrame(record,"p0","p0",time,[{id:"p0",seat:"p0",serial:++serial,seen:time,input:JSON.stringify(keys)}],map);
    },
    reconnect(id){record=joinRoom(record,id,colors[1],id+"-again",time,map);}
  };
}

test("eight seats spawn together; movement and drops cross three viewports before the page-bottom ring-out",()=>{
  const map=documentMap(),room=openRoom(map);
  const initial=room.read("p0");
  assert.equal(initial.phase,"fight");
  assert.equal(initial.players.length,CAP);
  assert.equal(new Set(initial.players.map(p=>[p.x,p.y].join(","))).size,CAP);
  assert.ok(initial.players.every(p=>p.y<=HEIGHT/2&&p.ground));
  for(let i=0;i<90&&room.me().x<350;i++) room.tick({right:true});
  assert.ok(room.me().x>320&&room.me().x<390);
  for(let i=0;i<120&&!(room.me().ground&&room.me().y===850);i++)room.tick();
  const p=room.me(),lives=p.lives;
  assert.equal(p.y,850);
  assert.equal(lives,3);
  // Throw from the caption into the space above the lower photograph.
  const picture=map.tiles.find(t=>t.id==="picture");
  room.tick({left:true,bomb:1});
  let crossedGap=false;
  for(let i=0;i<80&&!room.read("p0").craters.length;i++){
    const grenade=room.read("p1").bombs[0];
    if(grenade&&grenade.y>930&&grenade.y<picture.y-5)crossedGap=true;
    room.tick();
  }
  assert.ok(crossedGap);
  const [crater]=room.read("p0").craters;
  assert.ok(crater&&crater.x>picture.x&&crater.x<picture.x+picture.w);
  assert.ok(Math.abs(crater.y-picture.y)<30);
  assert.equal(crater.r,CRATER_RADIUS);
  assert.equal(landingY(layout(room.read("p0")),crater.x,picture.y-1,picture.y+picture.h,4),Infinity);
  room.reconnect("p1");
  assert.deepEqual(room.read("p1").craters,[crater]);
  assert.equal(room.read("p1").players.find(a=>a.id==="p0").y,850);
  let down=0;
  for(const next of [1488,2170]){
    room.tick({down:++down});
    for(let i=0;i<100&&!(room.me().ground&&room.me().y===next);i++)room.tick();
    assert.equal(room.me().y,next);
    assert.equal(room.me().lives,lives);
  }
  room.tick({down:++down});
  let last=room.me();
  for(let i=0;i<100 && room.me().lives===lives;i++){
    last=room.me();
    assert.ok(last.y<=worldHeight(map)+32);
    room.tick();
  }
  assert.ok(last.y>worldHeight(map));
  assert.equal(room.me().lives,lives-1);
  assert.ok(room.me().ground&&room.me().y<=HEIGHT/2);
});

test("the same crater cuts a fixed surface on both full pages and earlier maps",()=>{
  const map=documentMap(),cut=map.tiles[4],x=cut.x+cut.w/2;
  cut.fixed=true;
  const damage={broken:[],craters:[{x,y:cut.y-5,r:CRATER_RADIUS}]};
  const old={...map,scene:{...map.scene,version:1}};
  assert.equal(worldHeight(old),HEIGHT);
  assert.equal(worldHeight(null),HEIGHT);
  assert.equal(landingY(layout({...damage,map:old}),x,cut.y-1,cut.y+40,9),Infinity);
  assert.equal(landingY(layout({...damage,map}),x,cut.y-1,cut.y+40,9),Infinity);
  assert.equal(landingY(layout({...damage,map:old}),x,cut.y-1,cut.y+40,9),Infinity);
});

test("all destructible ledges may disappear; subsequent entrants spawn aloft without creating replacement geometry",()=>{
  const map=documentMap();
  map.tiles=[ledge("first",240,110,32),ledge("second",400,208,32),ledge("last",350,1480,32)];
  const room=emptyRoom(1000,map);
  room.craters=map.tiles.map(t=>({x:t.x+t.w/2,y:t.y-5,r:CRATER_RADIUS}));
  const p=enter(room,"guest",colors[1],"tab",1100);
  assert.equal(p.ground,false);
  assert.equal(p.y,48);
  assert.equal(landingY(layout(room),p.x,0,map.scene.height,9),Infinity);
});

test("two views predict and draw the same deep-world landing regardless of camera position",()=>{
  const map=documentMap(),room=emptyRoom(1000,map);
  const a=enter(room,"a",colors[0],"a",1000);
  enter(room,"b",colors[1],"b",1000);
  Object.assign(a,{x:360,y:1478,ground:false,dy:220});
  const self=view(room,"a"),observer=view(room,"b");
  self.cameraY=1200;observer.cameraY=0;
  const predicted=createPrediction(),remote=createPresentation();
  predicted.accept(self,100);remote.accept(observer,100);
  assert.equal(predicted.sample(260).y,1488);
  assert.equal(remote.sample(260).players.find(p=>p.id==="a").y,1488);
});

test("collision lookup reuses a vertical index on a thousand ledges and still detects a band-edge contact",()=>{
  let reads=0;
  const surfaces=Array.from({length:1024},(_,i)=>({
    get x(){reads++;return 0;},y:i*48,w:200,h:18
  }));
  const y=600*48;
  assert.equal(landingY(surfaces,80,y-1,y+1,9),y);
  reads=0;
  for(let i=0;i<40;i++)assert.equal(landingY(surfaces,80,y-1,y+1,9),y);
  assert.ok(reads<40*32,"nearby standing/falling entities must not iterate every ledge");
});

test("historical pointer inputs spend no ammo, including in prediction; K throws immediately from the actor",()=>{
  const map=documentMap(),room=openRoom(map,2);
  const draw=createPresentation(),prediction=createPrediction();
  const initial=room.read("p0"),player=room.me();
  draw.accept(initial,100);prediction.accept(initial,100);
  const click={clientAt:125,bomb:1,aimBomb:1,aimX:125.5,aimY:1295.25};
  prediction.input(click,125);
  assert.equal(prediction.sample(125).grenades,5);
  assert.deepEqual(draw.sample(125,null,click).bombs,[]);
  room.tick(click);
  assert.equal(room.me().grenades,5);
  assert.deepEqual(room.read("p1").bombs,[]);
  assert.deepEqual(room.read("p1").craters,[]);

  const keys={...click,clientAt:150,bomb:2};
  prediction.input(keys,150);
  assert.equal(prediction.sample(150).grenades,4);
  const preview=draw.sample(150,null,keys).bombs[0],expected=grenadeLaunch(player);
  assert.deepEqual([preview.x,preview.y,preview.vx,preview.vy],[expected.x,expected.y,expected.vx,expected.vy]);
  room.tick(keys);
  const actual=room.read("p1").bombs[0];
  assert.equal(actual.owner,player.id);
  assert.equal(actual.x,expected.x+expected.vx*STEP);
  assert.ok(actual.y<expected.y);
  assert.deepEqual(room.read("p0").bombs,room.read("p1").bombs);
  for(let i=0;i<45&&!room.read("p0").craters.length;i++)room.tick(keys);
  const [crater]=room.read("p0").craters;
  assert.equal(crater.r,85);
  assert.ok(crater.x>player.x&&crater.y<300);
  assert.equal(room.me().grenades,4);
  room.reconnect("p2");
  assert.deepEqual(room.read("p2").craters,[crater]);
});

test("a saved, still-armed mouse bomb is retired while its earlier settled blast stays intact",()=>{
  const map=documentMap(),room=emptyRoom(1000,map);
  const player=enter(room,"one",colors[0],"seat",1000);
  room.craters=[{x:450,y:1000,r:60}];
  room.bombs=[{id:1,owner:player.id,x:325,y:1999,placed:true,vx:0,vy:0,fuse:.01}];
  assert.deepEqual(view(room,player.id).bombs,[]);
  advance(room,1050);
  assert.deepEqual(room.bombs,[]);
  assert.deepEqual(room.bursts,[]);
  assert.deepEqual(view(room,player.id).craters,[{x:450,y:1000,r:60}]);
});
