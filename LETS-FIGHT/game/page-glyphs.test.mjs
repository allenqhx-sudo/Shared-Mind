import test from "node:test";
import assert from "node:assert/strict";
import { advance, colors, emptyRoom, enter, landingY, layout, STEP, view } from "./arena.mjs";
import { decodeGlyph, encodeGlyph, glyphAtId } from "./page-glyphs.mjs";
import { createPrediction } from "./prediction.mjs";
import { joinRoom, runFrame, snapshot } from "./room.mjs";

const scientist="👩🏽‍🔬",accented="e\u0301";
const glyphWords=["A",scientist,accented,"字"];
function textNode(id,x=100,y=1230){
  let offset=0;
  const edges=[0,8.25,40,50.5,75];
  return {kind:"text",tag:"h2",x,y,w:75,h:24,tileId:id,text:glyphWords.join(""),
    glyphs:glyphWords.flatMap((s,i)=>[offset+=s.length,edges[i],edges[i+1]])};
}
function makePage(){
  return {id:"native-text",tiles:[
    {id:"row",x:100,y:1230,w:75,h:24},{id:"paper",x:85,y:1295,w:135,h:18}
  ],scene:{version:2,width:1100,height:2000,scale:1,offsetX:0,offsetY:0,nodes:[
    {kind:"box",x:85,y:1220,w:135,h:100,bg:"#e63f15"},textNode("row")
  ]}};
}
const aimed=(shot,x,y=1238)=>({shot,aimShot:shot,aimX:x,aimY:y});
function play(map){
  const r=emptyRoom(1000,map);
  const player=enter(r,"a",colors[0],"s",1000);
  let seq=0;
  function step(keys={},ms=STEP*1000){
    const seen=r.time+ms;
    advance(r,seen,[{id:"a",seat:"s",serial:++seq,seen,input:JSON.stringify(keys)}]);
  }
  return {r,player,step};
}

test("a stored grapheme mark removes the original character support while preserving adjacent text and the sheet",()=>{
  const map=makePage(),scene=map.scene;
  const snapshotBefore=JSON.stringify(scene);
  const sim=play(map),id=encodeGlyph(1,1);
  sim.r.damagedGlyphs=[id];
  Object.assign(sim.player,{x:124,y:1230,ground:true});
  assert.equal(glyphAtId(scene,id).text,scientist);
  assert.deepEqual(decodeGlyph(id),{nodeIndex:1,glyphIndex:1});
  const surface=layout(sim.r);
  assert.deepEqual(surface.find(t=>t.id==="row").textSpans,[100,108.25,140,175]);
  assert.equal(landingY(surface,108.24,1229,1260,.005),1230);
  assert.equal(landingY(surface,108.26,1229,1260,.005),Infinity);
  assert.equal(landingY(surface,124,1229,1340,9),1295);
  sim.step();
  assert.ok(!sim.player.ground&&sim.player.y>1230);
  assert.deepEqual(sim.r.craters,[]);
  assert.equal(JSON.stringify(scene),snapshotBefore);

  sim.r.damagedGlyphs=[encodeGlyph(1,2)];
  assert.equal(glyphAtId(scene,sim.r.damagedGlyphs[0]).text,accented);
  assert.equal(landingY(layout(sim.r),145,1229,1256,.2),Infinity);
  assert.equal(landingY(layout(sim.r),145,1229,1256,9),1230);
});

test("historical RTL glyph IDs resolve in logical order to their measured visual intervals",()=>{
  const scene={version:2,nodes:[{kind:"text",x:15,y:15,w:24,h:20,text:"אב",glyphs:[1,11.9,24,2,0,11.9]}]};
  assert.deepEqual([glyphAtId(scene,0).text,glyphAtId(scene,0).x],["א",26.9]);
  assert.deepEqual([glyphAtId(scene,1).text,glyphAtId(scene,1).x],["ב",15]);
  assert.equal(glyphAtId({...scene,version:1},0),null);
});

test("coincident painted materials retain collision until the last supporting owner is removed",()=>{
  const map=makePage(),first=map.scene.nodes[1];
  const second={...first,glyphs:[1,0,20,2,20,45,3,45,75],text:"XYZ"};
  map.scene.nodes.push(second);
  const state={map,broken:[],craters:[],damagedGlyphs:[encodeGlyph(1,1)]};
  assert.equal(landingY(layout(state),125,1229,1256,.1),1230);
  state.damagedGlyphs.push(encodeGlyph(2,1));
  assert.equal(landingY(layout(state),125,1229,1256,.1),Infinity);
  assert.equal(landingY(layout(state),115,1229,1256,.1),1230);
  const other=makePage();other.scene.nodes[0].tileId="row";
  assert.equal(landingY(layout({...state,map:other}),125,1229,1256,.1),1230);
});

test("legacy hot state, replayed input, refresh and host change keep the glyph set until a second player joins, which restores the page",()=>{
  const map=makePage(),id=encodeGlyph(1,1);
  let rec=joinRoom(null,"a",colors[0],"s",1000,map);
  const craters=[{x:200,y:1600,r:9},{x:270,y:1660,r:60}];
  const oldState=JSON.parse(rec.state);
  oldState.damagedGlyphs=[id];
  oldState.craters=craters;
  rec={...rec,state:JSON.stringify(oldState)};
  const row={id:"a",seat:"s",serial:1,seen:1025,input:JSON.stringify(aimed(1,148))};
  rec=runFrame(rec,"a","s",1025,[row],map);
  rec=runFrame(rec,"a","s",1050,[row],map);
  rec=joinRoom(rec,"b",colors[1],"observer",1075,map);
  rec=joinRoom(rec,"a",colors[0],"reloaded",1100,map);
  rec=runFrame(rec,"b","observer",3725,[],map);
  assert.equal(rec.host,"b");
  // a second player joining starts the countdown on a whole page again
  for(const actor of ["a","b"]){
    const scene=snapshot(rec,actor,map);
    assert.deepEqual(scene.damagedGlyphs,[]);
    assert.deepEqual(scene.craters,[]);
    assert.deepEqual(scene.shots,[]);
    assert.equal(landingY(layout(scene),125,1229,1256,9),1230);
  }
  const state=JSON.parse(rec.state);state.phase="result";state.endAt=3750;
  rec=runFrame({...rec,state:JSON.stringify(state)},"b","observer",3750,[],map);
  assert.deepEqual(snapshot(rec,"b",map).damagedGlyphs,[]);
  assert.deepEqual(snapshot(rec,"b",map).craters,[]);
  assert.equal(landingY(layout(snapshot(rec,"a",map)),125,1229,1256,9),1230);
});

test("same-tick glyph confirmation updates a grounded local predictor without waiting for another room tick",()=>{
  const map=makePage(),sim=play(map);
  Object.assign(sim.player,{x:125,y:1230,ground:true});
  const predictor=createPrediction();
  predictor.accept(view(sim.r,"a"),100);
  assert.equal(predictor.sample(140).y,1230);
  sim.r.damagedGlyphs.push(encodeGlyph(1,1));
  predictor.accept(view(sim.r,"a"),140);
  assert.ok(predictor.sample(210).y>1230);
});

test("overlapping clusters from a shaped run retain the surviving character and its support",()=>{
  const map=makePage();
  map.scene.nodes[1]={...textNode("row"),text:"ff",glyphs:[1,0,20,2,0,20]};
  const sim=play(map);
  sim.r.damagedGlyphs=[encodeGlyph(1,0)];
  assert.equal(landingY(layout(sim.r),110,1229,1256,.2),1230);
  sim.r.damagedGlyphs.push(encodeGlyph(1,1));
  assert.equal(landingY(layout(sim.r),110,1229,1256,.2),Infinity);
});

function measuredLine(node,x,width){
  const map=makePage();
  map.scene.nodes[1]={kind:"text",tileId:"row",y:1230,h:24,...node};
  map.tiles[0]={...map.tiles[0],x,w:width};
  return (...indices)=>layout({map,damagedGlyphs:indices.map(i=>encodeGlyph(1,i))});
}

test("a selected phrase loses only actual support, including spaces and rounded edges after its last mark",()=>{
  const node={text:"X A B Y",x:80.4,w:70,relay:true,tileGlyphs:[2,5],
    glyphs:Array.from({length:7},(_,i)=>[i+1,i*10,i*10+10]).flat()};
  const withHits=measuredLine(node,100,30);
  assert.equal(withHits(0,6)[0].textSpans,undefined,"the neighbouring text is outside the selected phrase");
  const leftTorn=withHits(2);
  assert.deepEqual(leftTorn[0].textSpans,[120.4,130]);
  assert.equal(landingY(leftTorn,115,1229,1260,.05),Infinity,"no support from the space before B");
  assert.deepEqual(withHits(4)[0].textSpans,[100,110.4],"A retains its rounded left edge");
  const gone=withHits(2,4);
  assert.deepEqual(gone[0].textSpans,[]);
  assert.equal(landingY(gone,100.2,1229,1260,.05),Infinity,"no rounding sliver survives");
  assert.equal(landingY(gone,115,1229,1260,9),Infinity);
});

test("RTL text clips measured visual intervals before computing support",()=>{
  // Logical glyph 3 lies entirely behind overflow and glyph 0 is outside
  // the selected run. Neither can preserve the phrase after 1 and 2 are gone.
  const withHits=measuredLine({text:"אבגד",x:100.6,w:40,dir:"rtl",relay:true,tileGlyphs:[1,4],
    clip:[0,12,0,13],glyphs:[1,30,40,2,20,30,3,10,20,4,0,10]},114,15);
  assert.equal(withHits(0,3)[0].textSpans,undefined);
  assert.deepEqual(withHits(1)[0].textSpans,[114,120.6]);
  assert.deepEqual(withHits(2)[0].textSpans,[120.6,129]);
  assert.deepEqual(withHits(1,2)[0].textSpans,[]);
});

test("a selected ligature keeps overlapping support until both selected clusters disappear",()=>{
  const withHits=measuredLine({text:"xffy",x:120.4,w:40,relay:true,tileGlyphs:[1,3],
    glyphs:[1,0,12,2,10,30,3,10,30,4,28,40]},130,20);
  assert.equal(withHits(1)[0].textSpans,undefined);
  assert.deepEqual(withHits(1,2)[0].textSpans,[]);
});

test("a relay keeps spaces between surviving letters while a historical whole-run platform preserves its original supports",()=>{
  const node={text:"A B C",x:100.4,w:50,glyphs:[1,0,10,2,10,20,3,20,30,4,30,40,5,40,50]};
  const withHits=measuredLine({...node,relay:true,tileGlyphs:[0,5]},100,50);
  assert.deepEqual(withHits(0)[0].textSpans,[120.4,150]);
  assert.deepEqual(withHits(2)[0].textSpans,[100,110.4,140.4,150]);
  assert.deepEqual(withHits(0,2,4)[0].textSpans,[]);

  const legacy=measuredLine(node,100,50);
  assert.deepEqual(legacy(2)[0].textSpans,[100,120.4,130.4,150]);
  assert.deepEqual(legacy(0,2,4)[0].textSpans,[100,100.4,110.4,120.4,130.4,140.4]);
});

test("rooms created before glyph marks existed still expose a playable text platform",()=>{
  const map=makePage();
  const room=joinRoom(null,"a",colors[0],"seat",1000,map);
  const legacy=JSON.parse(room.state);
  delete legacy.damagedGlyphs;
  const snap=snapshot({...room,state:JSON.stringify(legacy)},"a",map);
  assert.deepEqual(snap.damagedGlyphs,[]);
  assert.equal(landingY(layout(snap),125,1229,1256,.2),1230);
});
