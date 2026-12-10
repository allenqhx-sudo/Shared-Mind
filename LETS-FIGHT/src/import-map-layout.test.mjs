import assert from "node:assert/strict";
import test from "node:test";
import {CAP,HEIGHT,STEP,advance,colors,emptyRoom,enter,landingY,layout,stepPlayer} from "../game/arena.mjs";
import {finishDocumentMap} from "./import-map.mjs";
import {fullPageLimits} from "./room-scene.mjs";
import {layoutPagePlatforms,layoutDocumentPlatforms} from "./import-map-layout.mjs";
// Chromium, 1100 CSS px wide. These are rendered source rectangles, before
// applying the camera. MDN includes the image boxes and inline text ranges
// from the importer's sandbox, including the wrapper, visible card borders and measured first lines.
// https://mdn.github.io/css-examples/css-cookbook/card.html
const mdn = [
  ["section",0,0,726,1029.9],
  ["section",11,30.2,340,430.8],
  ["heading",20,44.2,218.1,32],
  ["image",12,90.4,338,200],
  ["text",20,320.6,302.9,21],
  ["section",371,30.2,340,430.8],
  ["heading",380,44.2,218.1,32],
  ["image",372,90.4,338,200],
  ["text",380,320.6,119.5,21],
  ["section",372,415.1,338,44.8],
  ["section",11,480.9,340,518.7],
  ["heading",20,494.9,267.7,32],
  ["image",12,584.3,338,200],
  ["text",20,814.5,307.2,21],
  ["section",12,953.9,338,44.8],
  ["section",371,480.9,340,518.7],
  ["heading",380,494.9,218.1,32],
  ["image",372,541.1,338,200],
  ["text",380,771.3,302.9,21]
];

// Heading/paragraph Range bounds from a different live document, with scripts
// disabled and only permitted same-origin styles available during measurement.
// https://www.w3.org/Style/Examples/007/center.en.html
const article = [
  ["text",8,8,69.3,17],
  ["heading",8,47.4,467,36],
  ["text",8,105.9,184.4,17],
  ["heading",8,143.8,171.3,26],
  ["text",8,190.7,597.2,17],
  ["text",48,224.7,142.6,17],
  ["text",48,242.7,238.6,17],
  ["text",48,260.7,257.7,17],
  ["text",8,294.7,825.1,17],
  ["text",48,328.7,191,17],
  ["text",48,346.7,299.5,17],
  ["text",48,364.7,227.5,17],
  ["heading",8,402.6,226,26],
  ["text",8,449.5,982.8,17],
  ["text",8,529.5,470.1,17],
  ["text",115.3,590.5,869.4,17],
  ["heading",8,655.4,278.2,26],
  ["text",8,702.3,1076.4,17],
  ["text",486,920.3,119.1,17],
  ["text",8,1125.3,770.6,17],
  ["text",51,1292.3,211.5,17],
  ["heading",8,1375.2,204.6,26],
  ["text",8,1422.1,1040.9,17],
  ["text",8,1492.1,1059.2,17],
  ["text",51,1762.1,276.3,17],
  ["heading",8,1882,351.3,26],
  ["text",8,1928.9,1072.9,17],
  ["text",51,2080.9,237.7,17],
  ["text",8,2196.9,226.6,17],
  ["text",8,2291.9,188.9,17],
  ["text",8,2461.9,147,17],
  ["text",48,2495.9,712.5,17],
  ["text",48,2513.9,295,17],
  ["text",48,2531.9,746.2,17],
  ["text",48,2549.9,889.5,17],
  ["text",8,2583.9,1025.5,17]
];
function makeFeatures(records) {
  return records.map(([kind,x,y,w,h],i)=>({id:"f"+i,kind,x,y,w,h,title:kind+" "+i}));
}

function alignedLayout(records,pageHeight) {
  const features = makeFeatures(records);
  const { tiles, view } = layoutPagePlatforms(features,{pageWidth:1100,pageHeight});
  assert.ok(tiles.length >= 3 && tiles.length <= 8);
  assert.equal(tiles.filter(t=>t.fixed).length,1);
  assert.equal(new Set(tiles.map(t=>t.featureId)).size,tiles.length);
  for (const tile of tiles) {
    const f = features.find(f=>f.id===tile.featureId);
    assert.ok(f);
    assert.equal(tile.x,Math.round(f.x*view.scale+view.offsetX));
    assert.equal(tile.y,Math.round(f.y*view.scale+view.offsetY));
    assert.equal(tile.x+tile.w,Math.round((f.x+f.w)*view.scale+view.offsetX));
    assert.equal(tile.y+tile.h,Math.round((f.y+Math.min(f.h,24))*view.scale+view.offsetY));
    assert.ok(tile.x >= 0 && tile.x+tile.w <= 1100 && tile.y>=38 && tile.y+tile.h<=580);
    for (const upper of tiles) {
      if (upper!==tile && upper.y<=tile.y && upper.x<tile.x+tile.w && upper.x+upper.w>tile.x) {
        assert.ok(tile.y-(upper.y+upper.h)>=37, "nested/adjacent DOM boxes must leave headroom");
      }
    }
  }
  return { view, tiles };
}

function canReturn(player, surface, fixed) {
  const target = Math.max(fixed.x+12,Math.min(fixed.x+fixed.w-12,player.x));
  for (const secondPress of [12,16,19,90]) {
    const p = structuredClone(player);
    for (let tick=0; tick<80 && p.y<HEIGHT+32; tick++) {
      stepPlayer(p,{ jump:tick<secondPress?1:2, left:p.x>target+3, right:p.x<target-3 },surface);
      if (tick>1 && p.ground && p.y===fixed.y && p.x>fixed.x+8 && p.x<fixed.x+fixed.w-8) return true;
    }
  }
  return false;
}

function verifyFight(tiles) {
  const map = {id:"source-test",tiles};
  const base = emptyRoom(0,map);
  for(let slot=0;slot<CAP;slot++) enter(base,"p"+slot,colors[slot],"s"+slot,0);
  const players = Object.values(base.people);
  assert.equal(new Set(players.map(p=>[p.x,p.y].join(","))).size,CAP);
  for (const p of players) assert.equal(landingY(layout(base),p.x,p.y,p.y+.3,9),p.y);
  const fixed = tiles.find(t=>t.fixed);
  for (const breach of tiles.filter(t=>!t.fixed)) {
    for (const fraction of [.5,.2,.8]) {
      const x = breach.x+breach.w*fraction;
      if (landingY(layout(base),x,breach.y,breach.y+.3,9)!==breach.y) continue;
      const room = structuredClone(base);
      room.phase="fight";
      const p=room.people.p0;
      Object.assign(p,{x,y:breach.y,shield:2});
      room.bombs.push({id:1,owner:"p1",x,y:breach.y-5,vx:0,vy:0,fuse:.001});
      advance(room,STEP*1000);
      assert.equal(room.craters.length,1);
      const surface=layout(room);
      if (landingY(surface,x,breach.y-.1,HEIGHT+33,9)!==Infinity || !canReturn(p,surface,fixed)) continue;
      assert.equal(landingY(surface,fixed.x+fixed.w/2,fixed.y-.1,fixed.y+.1,9),fixed.y);
      const lives=p.lives;
      for(let i=0;i<80 && p.lives===lives;i++) advance(room,room.time+STEP*1000);
      assert.equal(p.lives,lives-1,"standing above the new hole drops the player out");
      return;
    }
  }
  assert.fail("need both a real exit through a blasted edge and a playable return jump to the fixed surface");
}

test("MDN example keeps its original heading and two photographs together in the top screen",()=>{
  const {tiles,view}=alignedLayout(mdn,1030);
  for (const index of [2,3,6,7]) {
    const [,x,y,w,h]=mdn[index];
    assert.ok(x*view.scale+view.offsetX>=0 && (x+w)*view.scale+view.offsetX<=1100);
    assert.ok(y*view.scale+view.offsetY>=0 && (y+h)*view.scale+view.offsetY<=580);
  }
  assert.ok(tiles.some(t=>mdn[Number(t.featureId.slice(1))][0]==="image"));
  assert.ok(tiles.some(t=>t.featureId==="f2" || t.featureId==="f6"),"first-row title is a measured text landing");

  verifyFight(tiles);
});

test("dense W3C article preserves its single column and measured widths through collision, blast and return",()=>{
  const {tiles}=alignedLayout(article,5560);
  const column=tiles.filter(t=>article[Number(t.featureId.slice(1))][1]===8);
  assert.ok(column.length>=3);
  assert.equal(new Set(column.map(t=>t.x)).size,1);
  assert.ok(new Set(column.map(t=>t.w)).size>1);
  verifyFight(tiles);
});

test("one flat row of cards or a page-sized wrapper cannot produce three fictional landings",()=>{
  const source=makeFeatures([["section",0,0,1100,1100],["section",20,100,180,100],["section",240,100,180,100],["section",480,100,180,100]]);
  assert.throws(()=>layoutPagePlatforms(source,{pageWidth:1100,pageHeight:1100}),/three platforms within jumping distance/);
  const three=makeFeatures([["heading",125,60,220,30],["image",115,130,220,120],["text",140,310,195,42]]);
  assert.equal(layoutPagePlatforms(three,{pageWidth:1100,pageHeight:640}).tiles.length,3);
});

test("a padded header around a title cannot replace the first visible line as its landing",()=>{
  const features=makeFeatures(mdn);
  const wrapper={id:"padding",kind:"section",x:12,y:31.2,w:338,h:59.2,title:"Header"};
  const {tiles}=layoutPagePlatforms([wrapper,...features],{pageWidth:1100,pageHeight:1030});
  assert.ok(!tiles.some(t=>t.featureId==="padding"));
  assert.ok(tiles.some(t=>t.featureId==="f2"));
});

test("measurement preserves the original coordinates of candidate headings and photos",()=>{
  const source=makeFeatures([
    ["text",20.1,9.75,63.7,14],
    ["image",0,350,1100,410],
    ["text",50,620.3,519.65,19],
    ["text",50,646.3,484.35,19],
    ["section",0,1760,1100,124],
    ["heading",45,1780,385,60],
    ["text",45,1865,85,18]
  ]);
  const {tiles,view,featureTiles}=layoutDocumentPlatforms(source,{pageWidth:1100,pageHeight:1884},fullPageLimits);
  assert.deepEqual(view,{scale:1,offsetX:0,offsetY:0});
  assert.equal(tiles.length,2);
  for(const f of source){
    if(f.kind!=="heading"&&f.kind!=="image"){
      assert.equal(featureTiles.has(f.id),false);
      continue;
    }
    const tile=tiles.find(t=>t.id===featureTiles.get(f.id));
    assert.deepEqual([tile.x,tile.y,tile.x+tile.w,tile.y+tile.h],
      [Math.round(f.x),Math.round(f.y),Math.round(f.x+f.w),Math.round(f.y+Math.min(24,f.h))]);
    assert.equal(tile.fixed,false);
  }
});

test("measurement merges identical source edges and respects its candidate budget",()=>{
  const source=makeFeatures([["text",1,42,50,16],["section",1,42,50,20],["image",1,600,700,300],
    ["heading",1,600,700,20],["heading",4,1602,64,20]]);
  const doc={pageWidth:1100,pageHeight:1800};
  const {tiles,featureTiles}=layoutDocumentPlatforms(source,doc,fullPageLimits);
  assert.equal(tiles.length,2);
  assert.equal(featureTiles.get("f2"),featureTiles.get("f3"));
  assert.equal(layoutDocumentPlatforms(source.slice(0,3),doc,fullPageLimits).tiles.length,1);
  assert.throws(()=>layoutDocumentPlatforms(source,doc,{...fullPageLimits,maxTiles:1}),/more than/);
  const prose=layoutDocumentPlatforms(source.slice(0,2),doc,fullPageLimits);
  assert.deepEqual(prose.tiles,[]);
  assert.equal(prose.featureTiles.size,0);
});

// A monospace browser capture with a measured 8px range per visible character.
function printedLine(text,x,y,tag="p"){
  return {kind:"text",tag,text,x,y,w:text.length*8,h:20,size:16,color:"#222222",family:"monospace",
    weight:400,glyphs:Array.from(text,(_,i)=>[i+1,i*8,(i+1)*8]).flat()};
}

test("a framed input and a text-only page use their own printed geometry without mutating the source",async()=>{
  const lines=[80,220,370,520].map((y,i)=>printedLine("Article paragraph "+(i+1),150,y));
  const field={kind:"box",tag:"div",x:714,y:125,w:232,h:32,bg:"#ffffff",
    border:Array.from({length:4},()=>[2,"#767676"])};
  const scene={version:2,width:1100,height:1750,scale:1,offsetX:0,offsetY:0,background:"#ffffff",
    nodes:[...lines,field],images:[]};
  const freeze=(s,limits)=>finishDocumentMap("https://example.test/article","Article",[],s,limits);
  const map=await freeze(scene);
  const tile=map.tiles.find(t=>t.id===map.scene.nodes.at(-1).tileId);
  assert.deepEqual([tile.x,tile.y,tile.w],[field.x,field.y,field.w]);
  assert.ok(scene.nodes.every(n=>!n.tileId));
  assert.deepEqual(await freeze(scene),map);
  assert.match(map.id,/^web-[0-9a-f]{16}$/);
  await assert.rejects(freeze(scene,{...fullPageLimits,maxBytes:120}),/bytes/);
  const prose=await freeze({...scene,nodes:lines});
  assert.ok(prose.tiles.length>0&&prose.tiles.length<=lines.length);
  assert.deepEqual(new Set(prose.tiles.map(t=>t.id)),new Set(prose.scene.nodes.map(n=>n.tileId).filter(Boolean)));
  assert.deepEqual(prose.scene.nodes.map(n=>n.text),lines.map(n=>n.text));
  await assert.rejects(freeze({...scene,nodes:[]}));
  await assert.rejects(freeze({...scene,nodes:[
    {kind:"box",tag:"div",x:0,y:0,w:1100,h:1750,bg:"#aabbcc"},
    {kind:"image",tag:"img",x:880,y:88,w:20,h:20,image:0,alt:""}
  ],images:["decorative"]}));
});

test("a single heading or photograph keeps its original top edge and open space below",async()=>{
  const source="https://example.test/feature";
  for(const kind of ["heading","image"]){
    const feature={id:"f0",kind,x:130,y:610,w:470,h:kind==="image"?410:36,title:"Feature"};
    const doc={pageWidth:1100,pageHeight:1800};
    const measured=layoutDocumentPlatforms([feature],doc,fullPageLimits).tiles.map(({featureId,...edge})=>edge);
    const paint=kind==="image"?{kind:"image",tag:"img",image:0,alt:"Feature"}:
      {kind:"text",tag:"h2",text:"Feature",color:"#222222",family:"serif",weight:700,size:30};
    const node={...paint,x:feature.x,y:feature.y,w:feature.w,h:feature.h,tileId:measured[0].id};
    const scene={version:2,width:1100,height:1800,scale:1,offsetX:0,offsetY:0,
      background:"#ffffff",nodes:[node],images:kind==="image"?["picture"]:[]};
    const map=await finishDocumentMap(source,"Feature",measured,scene);
    assert.deepEqual(map.tiles,measured);
    assert.deepEqual(map.scene,scene);
  }
});

test("reliable return hops can follow printed text; an empty copy of the gap remains open",async()=>{
  const doc={pageWidth:1100,pageHeight:1100};
  const captions=[printedLine("Wildlife field notes",200,110,"h2"),printedLine("Field trip details",200,596,"h2")];
  const features=captions.map((c,i)=>({id:"f"+i,kind:"heading",title:c.text,x:c.x,y:c.y,w:c.w,h:c.h}));
  const {tiles,featureTiles}=layoutDocumentPlatforms(features,doc,fullPageLimits);
  const primaries=tiles.map(({featureId,...edge})=>edge);
  const headings=captions.map((c,i)=>({...c,tileId:featureTiles.get(features[i].id)}));
  const links=[printedLine("Audio transcript",300,272,"a"),printedLine("Field report",290,434,"a")];
  const scene={version:2,width:1100,height:1100,scale:1,offsetX:0,offsetY:0,background:"#ffffff",
    nodes:[headings[0],...links,headings[1]],images:[]};
  const freeze=nodes=>finishDocumentMap("https://example.test/gap","Separated headings",primaries,{...scene,nodes});
  const map=await freeze(scene.nodes);
  assert.deepEqual(map.tiles.filter(t=>primaries.some(p=>p.id===t.id)),primaries);
  for(const n of map.scene.nodes.slice(1,3)){
    const t=map.tiles.find(t=>t.id===n.tileId);
    assert.ok(t&&t.x>=n.x&&t.x+t.w<=n.x+n.w&&t.y===n.y);
  }
  assert.deepEqual(map.scene.nodes.map(n=>n.text),scene.nodes.map(n=>n.text));
  assert.deepEqual(await freeze(scene.nodes),map);
  const empty=await freeze(headings);
  assert.deepEqual(empty.tiles,primaries);
});

test("thinning a cluster removes stale bindings without mutating the original room capture",async()=>{
  const features=makeFeatures(Array.from({length:fullPageLimits.maxTiles+1},(_,i)=>
    ["heading",100+(i%32),110+Math.floor(i/32),320,30]));
  const {tiles,featureTiles}=layoutDocumentPlatforms(features,{pageWidth:1100,pageHeight:580},{maxTiles:fullPageLimits.maxNodes});
  assert.ok(tiles.length>fullPageLimits.maxTiles);
  const measured=tiles.map(({featureId,...edge})=>edge);
  const nodes=features.map(f=>({kind:"text",tag:"h2",text:f.title,x:f.x,y:f.y,w:f.w,h:f.h,
    size:24,family:"serif",color:"#111111",weight:700,tileId:featureTiles.get(f.id)}));
  const scene={version:2,width:1100,height:580,scale:1,offsetX:0,offsetY:0,background:"#ffffff",nodes,images:[]};
  const original=structuredClone({scene,measured});
  const map=await finishDocumentMap("https://example.test/cluster","Cluster",measured,scene);
  const selected=new Set(map.tiles.map(t=>t.id));
  assert.ok(selected.size>0&&selected.size<measured.length);
  for(const [index,node] of map.scene.nodes.entries()){
    const originalId=nodes[index].tileId;
    assert.equal(node.tileId,selected.has(originalId)?originalId:undefined);
  }
  assert.deepEqual({scene,measured},original);
});
