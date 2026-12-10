import test from "node:test";
import assert from "node:assert/strict";
import {landingY} from "../game/terrain.mjs";
import {glyphLanding,reliable} from "./page-bridges.mjs";
import {selectPagePlatforms} from "./page-routes.mjs";

const limits={maxTiles:1024};
const box=(x,y,w,h,props={})=>({kind:"box",tag:"div",x,y,w,h,bg:"#314455",...props});
const border=color=>Array.from({length:4},()=>[2,color]);
const scene=(nodes,height=2400)=>({version:2,width:1100,height,background:"#ffffff",nodes,images:[]});
function primary(id,x,y,w,kind="text"){
  const tag=kind==="image"?"img":"h2";
  const n={kind,tag,x,y,w,h:kind==="image"?104:27,tileId:id,...(kind==="text"?{text:"Heading"}:{image:0})};
  const tile={id,x,y,w,h:24,art:"web",fixed:false,title:"",section:"",body:""};
  return {n,tile};
}
const run=(nodes,anchors=[],custom=limits)=>selectPagePlatforms(anchors,scene(nodes),custom);
const native=result=>result.tiles.filter(t=>t.id.startsWith("web-"));
const relays=result=>result.scene.nodes.filter(n=>n.relay);
function measured(text,x,y,props={}){
  let end=0,edge=0;
  const glyphs=[];
  for(const {segment} of new Intl.Segmenter("en",{granularity:"grapheme"}).segment(text)){
    const w=/^\s+$/.test(segment)?4:9;
    end+=segment.length;glyphs.push(end,edge,edge+w);edge+=w;
  }
  return {kind:"text",tag:"p",x,y,w:edge,h:20,text,color:"#171717",glyphs,...props};
}
function checkOwners(result){
  const ids=new Set(result.tiles.map(t=>t.id));
  assert.equal(ids.size,result.tiles.length);
  for(const t of result.tiles){
    assert.match(t.id,/^web-[1-9]\d*$/);
    assert.equal(t.fixed,false);
    assert.equal(t.art,"web");
    assert.ok(result.scene.nodes.some(n=>n.tileId===t.id));
  }
  assert.ok(result.scene.nodes.every(n=>!n.tileId||ids.has(n.tileId)));
}

test("a visible search field beats its outer chrome; no new art or bridge to the neighbouring button",()=>{
  const nodes=[box(20,40,970,80,{tag:"nav",bg:"#eef1f7"}),
    box(500,64,245,36,{control:"field",bg:"#ffffff",border:border("#555555")}),
    box(760,64,90,36,{control:"button"}),
    {kind:"text",tag:"span",x:512,y:71,w:100,h:20,text:"Search books"}];
  const frozen=scene(nodes),before=JSON.stringify(frozen);
  const result=selectPagePlatforms([],frozen,limits);
  checkOwners(result);
  assert.equal(result.tiles.length,1);
  assert.equal(result.scene.nodes[1].tileId,result.tiles[0].id);
  assert.deepEqual([result.tiles[0].x,result.tiles[0].y,result.tiles[0].w],[500,64,245]);
  assert.equal(JSON.stringify(frozen),before);
  assert.equal(result.scene.nodes.length,nodes.length);
  assert.deepEqual(selectPagePlatforms(result.tiles,result.scene,limits),result);
});

test("a form's adjacent search and submit share one selection but have separate visible and physical edges",()=>{
  const nodes=[box(35,25,960,76,{tag:"nav",bg:"#eeeeee"}),
    box(233,44,248,36,{control:"field",formGroup:1,bg:"#ffffff",border:border("#666666")}),
    box(491,44,84,36,{control:"button",formGroup:1}),
    box(580,44,52,36,{control:"button",formGroup:1}),
    box(642,44,68,36,{control:"button"}),
    {kind:"text",tag:"span",x:505,y:50,w:30,h:19,text:"Go!"}];
  const original=structuredClone(nodes);
  const result=run(nodes);
  checkOwners(result);
  assert.deepEqual(result.tiles.map(t=>[t.x,t.y,t.w]),[[233,44,248],[491,44,84]]);
  assert.deepEqual(result.scene.nodes.map(({tileId,...paint})=>paint),original);
  assert.deepEqual(nodes,original);
  assert.notEqual(result.scene.nodes[1].tileId,result.scene.nodes[2].tileId);
  assert.equal(landingY(result.tiles,340,40,48,9),44);
  assert.equal(landingY(result.tiles,530,40,48,9),44);
  assert.equal(landingY(result.tiles,486,40,48,.25),Infinity);
  assert.deepEqual(selectPagePlatforms(result.tiles,result.scene,limits),result);
  assert.throws(()=>run(nodes,[],{maxTiles:1}),/more than/);
});

test("different owners, ordinary buttons, detached rows or hidden tops cannot extend a field",()=>{
  const field=box(300,110,240,36,{control:"field",formGroup:1});
  for(const button of [
    box(550,110,80,36,{control:"button",formGroup:2}),
    box(550,110,80,36,{control:"button"}),
    box(550,138,80,36,{control:"button",formGroup:1}),
    box(578,110,80,36,{control:"button",formGroup:1}),
    box(550,110,80,36,{control:"button",formGroup:1,clip:[2,0,0,0]}),
    box(330,110,80,36,{control:"button",formGroup:1})
  ]){
    const result=run([button,field]);
    assert.equal(result.tiles.length,1);
    assert.equal(result.scene.nodes[1].tileId,result.tiles[0].id);
  }
  const submit=box(192,110,80,36,{control:"button",formGroup:1,clip:[0,0,0,5]});
  const rtl=run([submit,field]);
  assert.deepEqual(rtl.tiles.map(t=>[t.x,t.w]),[[197,75],[300,240]],"a visible submit on the left can pair as well");
});

test("a short inset ordinary button yields to its clearly painted card edge, while navigation still yields to controls",()=>{
  const card=box(80,300,615,360,{tag:"section",bg:"#d8e3ee"});
  const action=box(90,310,125,34,{control:"button"});
  const nav=box(10,50,1050,82,{tag:"nav",bg:"#d8e3ee"});
  const toolbarButton=box(32,61,115,34,{control:"button"});
  const result=run([nav,toolbarButton,card,action]);
  assert.deepEqual(native(result).map(t=>[t.x,t.y,t.w]),[[32,61,115],[80,300,615]]);
  assert.equal(result.scene.nodes[3].tileId,undefined);
  const outside=box(690,310,110,34,{control:"button"});
  assert.ok(run([card,outside]).scene.nodes[1].tileId,"a separate neighbouring button is not demoted");
});

test("source rectangles work for linked cards, data cells, labels and a top-rule-only panel",()=>{
  const nodes=[box(70,60,260,70,{tag:"a",border:border("#101820")}),
    box(70,360,260,50,{tag:"td"}),box(70,665,130,40,{tag:"label"}),
    box(70,985,190,60,{tag:"li",bg:undefined,border:[[2,"#334455"],null,null,null]})];
  const result=run(nodes);
  checkOwners(result);
  assert.equal(native(result).length,4);
  assert.deepEqual(native(result).map(t=>[t.x,t.y,t.w,t.h]),[
    [70,60,260,24],[70,360,260,24],[70,665,130,24],[70,985,190,2]]);
});

test("only the visible uninterrupted top survives clipping, rounded corners and later opaque overlays",()=>{
  const nodes=[box(100,80,240,50,{radius:14,clip:[0,20,0,28]}),
    box(100,400,240,50),box(180,390,80,80,{bg:"#ffffff"}),
    box(450,800,220,100,{clip:[22,0,0,0]})];
  const result=run(nodes);
  assert.deepEqual(native(result).map(t=>[t.x,t.y,t.w]),[[128,80,192],[100,400,80]]);
  assert.ok(!result.scene.nodes[2].tileId&&!result.scene.nodes[3].tileId);
});

test("plain ink, a full-screen backdrop and a same-colour nested rectangle cannot create a platform",()=>{
  const page=[box(0,0,1100,2100,{tag:"main",bg:"#e0e0e0"}),
    box(100,180,360,92,{tag:"article",bg:"#e0e0e0"}),
    {kind:"text",tag:"td",x:100,y:198,w:150,h:24,text:"A table cell"},
    {kind:"box",tag:"li",x:60,y:420,w:120,h:28,marker:{type:"disc"}}];
  assert.throws(()=>run(page),/has no platforms/);
  assert.throws(()=>run([]),/has no platforms/);
});

test("close titles can be omitted without stale bindings while the original photo geometry is retained",()=>{
  const heading=primary("web-1",160,105,122);
  const image=primary("web-2",200,430,340,"image");
  const printed=[heading.n,image.n,box(140,80,205,30,{control:"field",border:border("#333333")})];
  const result=run(printed,[heading.tile,image.tile]);
  checkOwners(result);
  assert.equal(native(result).length,2);
  assert.ok(!result.scene.nodes[0].tileId);
  assert.equal(result.tiles[0],image.tile);
  assert.equal(result.scene.nodes[1],image.n);
  assert.equal(result.scene.nodes[2].tileId,"web-3");
});

test("same-height, diagonal and vertical source choices use the measured jump trajectory in both dimensions",()=>{
  // These four layouts were independently replayed with 350–500 ms between
  // jumps and a 75 ms movement-release window at either end of a 120px ledge.
  for(const [rise,rawGap] of [[0,305],[80,235],[130,190],[165,175]]){
    const nodes=[box(30,300,120,44),box(150+rawGap,300-rise,120,44)];
    const result=run(nodes);
    assert.equal(result.tiles.length,2,"rise="+rise+", gap="+rawGap);
  }
  assert.equal(run([box(30,120,120,44),box(190,70,120,44)]).tiles.length,1);
  assert.equal(run([box(30,180,120,34),box(30,50,120,34)]).tiles.length,2);
});

test("a missing one- or two-edge relay is restored only when it connects separate natural landings",()=>{
  const relay=[box(80,20,120,30,{control:"field"}),box(80,117,120,30),box(80,280,120,30,{control:"field"})];
  assert.deepEqual(run(relay).tiles.map(t=>t.y),[20,117,280]);
  const pair=[box(80,20,120,30,{control:"field"}),box(80,110,120,30),
    box(80,260,120,30),box(80,350,120,30,{control:"field"})];
  assert.deepEqual(run(pair).tiles.map(t=>t.y),[20,110,260,350]);
  const distant=run([box(20,54,140,50),box(820,1350,145,40)]);
  assert.deepEqual(native(distant).map(t=>[t.x,t.y]),[[20,54],[820,1350]]);
  assert.equal(distant.tiles.length,2,"no measured point exists in the gap");
});

test("dense rows and columns are thinned in two dimensions; overlapping paint and budget are deterministic",()=>{
  const nodes=[];
  for(let y=40;y<1900;y+=48)for(let x=35;x<1000;x+=80){
    nodes.push(box(x,y,60,34,{tag:"a"}),box(x,y,60,34,{tag:"div"}));
  }
  const result=run(nodes);
  checkOwners(result);
  assert.ok(result.tiles.length<100&&result.tiles.length>10);
  assert.ok(new Set(result.tiles.map(t=>t.x)).size>=2);
  assert.ok(new Set(result.tiles.map(t=>t.y)).size>=8);
  assert.ok(result.scene.nodes.every((n,i)=>!n.tileId||i%2===1),"the topmost visible owner gets the landing");
  assert.deepEqual(selectPagePlatforms(result.tiles,result.scene,limits),result);
  assert.throws(()=>run(nodes,[],{maxTiles:2}),/more than/);
});

function connected(tiles){
  const seen=new Set([tiles[0]]);
  for(const a of seen)for(const b of tiles)if(!seen.has(b)&&reliable(a,b))seen.add(b);
  return seen.size===tiles.length;
}

test("a real short part of a caption bridges two cards; the unmarked words stay unbound",()=>{
  const captions=measured("Read about nesting shorebirds in the field guide",160.3,230.2,{tag:"figcaption"});
  const r=run([box(120,70,140,40),captions,box(180,390,140,40)]);
  assert.equal(r.tiles.length,3);checkOwners(r);
  const [word]=relays(r);
  assert.ok(word.tileGlyphs[1]-word.tileGlyphs[0]<captions.glyphs.length/3);
  const [first,end]=word.tileGlyphs,g=word.glyphs;
  const phrase=word.text.slice(first?g[first*3-3]:0,g[end*3-3]);
  assert.match(" "+word.text+" ",new RegExp(" "+phrase+" "));
  const t=r.tiles.find(t=>t.id===word.tileId);
  const {x,y,w,h}=t;
  assert.deepEqual({x,y,w,h},glyphLanding(word,word.tileGlyphs,1100,2400));
  assert.ok(w<=130&&connected(r.tiles)&&!connected(r.tiles.filter(k=>k!==t)));
  assert.equal(landingY(r.tiles,x+w/2,y-3,y+4,1),y);
  assert.equal(landingY(r.tiles,x+w+3,y-3,y+4,1),Infinity);
  assert.deepEqual(selectPagePlatforms(r.tiles,r.scene,limits),r);
});

test("a thinned heading restored between platforms carries the glyph range required by the room",()=>{
  const heading=measured("Explore a wide",60,95,{tag:"h3",tileId:"web-1"});
  const original=primary("web-1",heading.x,heading.y,heading.w).tile;
  const result=run([
    box(60,20,180,36,{control:"field"}),heading,
    measured("First lesson",60,255),box(60,440,180,36,{control:"field"})
  ],[original]);
  const restored=result.scene.nodes[1];
  const tile=result.tiles.find(t=>t.id===restored.tileId);
  assert.equal(restored.relay,true);
  assert.equal(restored.text,heading.text);
  assert.deepEqual(glyphLanding(restored,restored.tileGlyphs,1100,2400),
    {x:tile.x,y:tile.y,w:tile.w,h:tile.h});
  assert.ok(connected(result.tiles));
});

test("native detours need no word relays; empty gaps of any orientation are preserved",()=>{
  const label=measured("real link",300,220,{tag:"a"});
  const detour=run([box(30,80,120,40),box(445,410,120,40),box(270,245,120,40),label]);
  assert.equal(detour.tiles.length,3);assert.equal(relays(detour).length,0);
  assert.ok(connected(detour.tiles));
  for(const [ax,ay,bx,by] of [[50,330,940,330],[100,100,450,400],[100,100,100,586]]){
    const r=run([box(ax,ay,120,36),box(bx,by,120,36)]);
    assert.equal(r.tiles.length,2);assert.equal(relays(r).length,0);
    assert.ok(!connected(r.tiles));
  }
});

test("a sparse route of whole grapheme ranges makes a text-only article playable",()=>{
  const nodes=Array.from({length:75},(_,i)=>measured(
    i%2?"Follow this illustrated trail across the wetlands":"松树林中沿着小溪可以发现很多小动物",45+i%3*75,20+i*25));
  const r=run(nodes);
  assert.ok(r.tiles.length>=10&&r.tiles.length<=16);
  assert.equal(r.tiles[0].y,20);
  assert.equal(r.tiles.at(-1).y,1870);
  assert.ok(connected(r.tiles));checkOwners(r);
  assert.ok(relays(r).every(n=>n.tileGlyphs&&n.glyphs[n.tileGlyphs[1]*3-3]<=n.text.length));
  assert.deepEqual(selectPagePlatforms(r.tiles,r.scene,limits),r);
  assert.throws(()=>run(nodes,[],{maxTiles:3}),/more than 3 platforms/);
  const single=run([measured("Ångström 🪶",80,100)]);
  assert.equal(single.tiles.length,1);
});

test("whitespace, hidden or overpainted words and an inseparable wide token leave the gap alone",()=>{
  const a=box(60,70,140,40),b=box(60,400,140,40);
  const caption=measured("Wildlife",80,230);
  for(const hidden of [
    [measured("    ",80,230)], [measured("W".repeat(45),80,230)],
    [{...caption,color:"#ffffff"}],
    [{...caption,clip:[0,0,0,4]}],
    [caption,box(40,217,250,52,{bg:"#ffffff"})]
  ]){
    const r=run([a,b,...hidden]);
    assert.equal(relays(r).length,0);assert.equal(r.tiles.length,2);
  }
  // The logical substring's rectangle intersects a third bidi glyph, so a
  // frame around it would include unrelated source content.
  const bidi={...measured("אב A",100,120),w:40,glyphs:[1,0,10,2,20,30,3,30,34,4,10,20]};
  assert.equal(glyphLanding(bidi,[0,2],1100,580),undefined);
  assert.ok(glyphLanding(bidi,[0,1],1100,580));
});

test("an ordinary word can bridge a horizontal gap without inserting any source paint or tile in the remaining gap",()=>{
  const n=measured("Catalogue",510,220,{tag:"a"});
  const r=run([box(97,220,120,40),n,box(798,220,100,36)]);
  assert.equal(relays(r).length,1);assert.ok(connected(r.tiles));
  assert.deepEqual(r.scene.nodes.map(({tileId,tileGlyphs,relay,...paint})=>paint),[box(97,220,120,40),n,box(798,220,100,36)]);
  const cut={...r.scene,nodes:r.scene.nodes.map((k,i)=>i===1?{...k,color:"#ffffff"}:k)};
  const again=selectPagePlatforms(r.tiles,cut,limits);
  assert.equal(again.tiles.length,2);
  assert.equal(again.scene.nodes[1].tileId,undefined);assert.equal(again.scene.nodes[1].relay,undefined);
});

test("a fully measured field of Chinese or RTL text uses visible glyph boundaries",()=>{
  for(const text of ["浮萍之间的小岛与海鸟", "مراقبة الطيور"]){
    const n=measured(text,210.35,70);
    if(text.includes("م"))for(let i=0;i<n.glyphs.length;i+=3){
      const left=n.w-n.glyphs[i+2],right=n.w-n.glyphs[i+1];
      n.glyphs[i+1]=left;n.glyphs[i+2]=right;
    }
    const r=run([n]);
    const [owner]=relays(r);
    assert.deepEqual(glyphLanding(owner,owner.tileGlyphs,1100,2400),
      {x:r.tiles[0].x,y:r.tiles[0].y,w:r.tiles[0].w,h:r.tiles[0].h});
  }
});

test("two adjoining source lines can use different horizontal portions for a diagonal route",()=>{
  function line(x,y,text){
    return {kind:"text",tag:"p",x,y,w:text.length*8,h:18,text,color:"#222222",
      glyphs:[...text].flatMap((_,i)=>[i+1,i*8,i*8+8])};
  }
  const r=run([box(50,100,170,40),line(80,260,"Follow the coastal path across the bay."),
    line(300,424,"The bridge meets the coastal trail."),box(280,600,170,40)]);
  assert.equal(relays(r).length,2);assert.ok(connected(r.tiles));
  assert.deepEqual(selectPagePlatforms(r.tiles,r.scene,limits),r);
});
