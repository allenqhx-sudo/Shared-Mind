import test from "node:test";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {build} from "esbuild";
import {readFile} from "node:fs/promises";
import {alphaMask,createPaperMask,usesSafariPaperAlpha} from "./paper-alpha.mjs";
import {checkedScene} from "./room-scene.mjs";
import {layout,LIP_LIFT} from "../game/arena.mjs";
import {landingY} from "../game/terrain.mjs";
import {craterPath,craterPoints,craterReach} from "../game/crater-shape.mjs";
// Load the actual TSX component in memory with the test renderer's React instance.
const bundle=await build({
  entryPoints:[fileURLToPath(new URL("./platforms.tsx",import.meta.url))],
  bundle:true, write:false, outdir:"in-memory", platform:"node", format:"esm", jsx:"automatic",
  plugins:[{name:"shared-react",setup(builder){
    builder.onResolve({filter:/^react(?:\/|$)/},args=>({path:import.meta.resolve(args.path),external:true}));
  }}]
});
const {Platforms}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles.find(f=>f.path.endsWith(".js")).contents).toString("base64"));
const css=bundle.outputFiles.find(f=>f.path.endsWith(".css")).text;
const png="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK04AAAAASUVORK5CYII=";
const copy="Daily notes <draft> & tea";
const card={id:"feature",x:104,y:136,w:200,h:80,title:"Legacy title",art:"web"};
const fixed={id:"rail",x:144,y:152,w:76,h:12,title:"Archive",art:"web",fixed:true};

function webMap(){
  return {id:"sample",title:"Paper",source:"https://example.test/paper",tiles:[card,fixed],scene:{
    version:1,width:1100,height:1600,scale:.5,offsetX:12,offsetY:24,background:"#ffffff",images:[png],
    nodes:[
      {kind:"box",tag:"article",tileId:card.id,x:184,y:224,w:400,h:160,bg:"#eeeedd",border:[[1,"#222222"],null,null,null]},
      {kind:"text",tag:"h1",tileId:card.id,x:212.25,y:234.5,w:307,h:44,text:copy,color:"#143055",size:32,
        family:"serif",weight:700,italic:true,underline:false,spacing:0},
      {kind:"image",tag:"img",x:600,y:300,w:400,h:220,image:0,alt:"A cup",fit:"cover",position:"50% 50%"}
    ]
  }};
}

const render=props=>renderToStaticMarkup(createElement(Platforms,props));

// Locate attributes inside this component's server-generated markup. React escapes
// quotes and angle brackets in attribute values, so attributes cannot create tags.
const tags=(html,tag="[a-zA-Z][a-zA-Z0-9:-]*")=>Array.from(html.matchAll(new RegExp("<("+tag+")\\b[^>]*>","g")),m=>m[0]);
const attr=(tag,name)=>tag?.match(new RegExp(' '+name+'="([^"]*)"'))?.[1];
const tagged=(html,name,value)=>tags(html).filter(t=>attr(t,name)===value);
const block=(html,tag)=>html.match(new RegExp("<"+tag+"\\b[^>]*>[\\s\\S]*?</"+tag+">"))?.[0]||"";

test("scene text stays native at its source position when the article is damaged",()=>{
  const map=webMap(),plain=render({map}),damaged=render({map,craters:[{x:167,y:154,r:25}]});
  assert.equal(tagged(plain,"data-renderer","page-world").length,1);
  const lines=tagged(plain,"data-paint-kind","text");
  assert.equal(lines.length,1);
  assert.equal(attr(lines[0],"data-source-tag"),"h1");
  assert.match(plain,/Daily notes &lt;draft&gt; &amp; tea/);
  assert.match(attr(lines[0],"style"),/left:212\.25px/);
  assert.match(attr(lines[0],"style"),/top:234\.5px/);
  assert.match(attr(lines[0],"style"),/font-size:32px/);
  assert.match(css,/\[data-paint-kind="?text"?\]\s*\{[^}]*user-select:\s*text/);
  const source=tagged(plain,"class","page-world-source")[0];
  assert.match(attr(source,"style"),/left:12px/);
  assert.match(attr(source,"style"),/top:24px/);
  assert.match(attr(source,"style"),/transform:scale\(0\.5\)/);
  assert.deepEqual(tagged(damaged,"data-paint-kind","text"),lines);
  assert.match(damaged,/Daily notes &lt;draft&gt; &amp; tea/);
  assert.equal(tags(plain,"canvas").length,0);
});

test("only supported, signature-matching embedded raster images reach a scene image element",()=>{
  const map=webMap();
  const external="https://example.test/other.png";
  const svg="data:image/svg+xml;base64,PHN2Zy8+";
  const mismatched=png.replace("image/png","image/jpeg");
  const invalid="data:image/png;base64,Tm90IGEgcGhvdG8=";
  map.scene.images=[png,external,svg,mismatched,invalid];
  const original=map.scene.nodes.at(-1);
  map.scene.nodes=map.scene.images.map((_,image)=>({...original,image,x:50*image}));
  const html=render({map});
  assert.deepEqual(tags(html,"img").map(t=>attr(t,"src")).filter(Boolean),[png]);
  for(const unsafe of [external,svg,mismatched,invalid])assert.equal(html.includes(unsafe),false);
});

test("world-space holes erase the complete page including overlapping fixed ledges",()=>{
  const map=webMap(),crater={x:159.5,y:158,r:26};
  const outside={x:970,y:415,r:30};
  const html=render({map,craters:[crater,outside],broken:[card.id]});
  const layers=tagged(html,"class","paper-cut-layer");
  assert.equal(layers.length,2);
  const [first,second]=layers.map(t=>attr(t,"style")??"");
  // The second circle misses every platform, but cuts the page artwork.
  assert.ok(first.includes(craterPath(crater)));
  assert.ok(first.includes(craterPath(outside)));
  // The overlapping missing card gets its own intersecting clip.
  assert.match(second,/M104 136V216H304V136Z/);
  assert.equal(attr(tagged(html,"data-platform",fixed.id)[0],"data-fixed"),"true");
  assert.doesNotMatch(html,/url\(#|<mask\b|page-world-rims/);
  assert.ok(html.indexOf(layers[0])<html.indexOf(layers[1]));
  for(const child of ['class="page-world-paper"','class="page-world-source"','class="page-world-edges"'])
    assert.ok(html.indexOf(child)>html.indexOf(layers[1]),"all page paint must share both clip layers");
});

test("the built-in arena and earlier tile-only imports retain playable platform elements",()=>{
  const builtIn=render({});
  assert.equal(tagged(builtIn,"data-renderer","page-world").length,0);
  assert.ok(tagged(builtIn,"data-platform","wire").length);
  assert.ok(tagged(builtIn,"data-platform","west").length);

  const {scene,...legacy}=webMap();
  const html=render({map:legacy,broken:[card.id]});
  assert.equal(tagged(html,"data-renderer","page-world").length,0);
  assert.equal(tagged(html,"data-platform",card.id).length,0);
  assert.ok(tagged(html,"data-platform",fixed.id).length);
  assert.match(html,/Archive/);

  // The fallback layers must cut the fixed ledge and source photos together.
  for(const [pinned,props] of [["west",{}],[fixed.id,{map:legacy}]]){
    const cut=render({...props,craters:[{x:150,y:160,r:85}]});
    const layer=tagged(cut,"class","paper-layer")[0];
    const layers=tagged(cut,"class","paper-cut-layer");
    assert.equal(layers.length,2);
    assert.ok(attr(layers[0],"style").includes(craterPath({x:150,y:160,r:85})));
    const position=cut.indexOf(tagged(cut,"data-platform",pinned)[0]);
    assert.ok(cut.indexOf(layer)<cut.indexOf(layers[0])&&position>cut.indexOf(layers[1]));
    assert.doesNotMatch(cut,/url\(#|page-world-rims/);
  }
});

function longPage(){
  const map=webMap();
  const upper=map.scene.nodes.find(node=>node.kind==="text");
  const image=map.scene.nodes.find(node=>node.kind==="image");
  const lower={...fixed,id:"deep-bridge",x:144,y:6340,w:340,h:48};
  map.tiles=[card,lower];
  map.scene={...map.scene,version:2,width:1100,height:9000,scale:1,offsetX:0,offsetY:0,nodes:[
    {...upper,text:"Opening spread",x:90,y:106,size:111,weight:950,spacing:-6.3},
    {...upper,text:"Late dispatch",tileId:lower.id,x:140,y:6214.5},
    {...image,alt:"Lower-page photograph",x:180,y:6370,w:312,h:95},
    {...upper,text:"End notes",y:8700}
  ]};
  return map;
}

const worldView=html=>{
  const surface=tagged(html,"class","page-world-surface")[0];
  assert.ok(surface,"page-world rendering must be active");
  const top=Number(attr(surface,"data-world-top"));
  const height=Number(attr(surface,"style")?.match(/(?:^|;)height:([\d.]+)px/)?.[1]);
  assert.ok(Number.isFinite(top)&&Number.isFinite(height),"window exposes a finite world origin and height");
  return {top,height};
};

test("v2 cameras mount only the nearby original text and raster images",()=>{
  const map=longPage(),cameraY=6128,viewHeight=570;
  const home=render({map,viewHeight});
  assert.match(home,/Opening spread/);
  const masthead=attr(tagged(home,"data-paint-kind","text")[0],"style");
  assert.match(masthead,/font-size:111px/);
  assert.match(masthead,/font-weight:950/);
  assert.match(masthead,/letter-spacing:-6\.3px/);
  assert.doesNotMatch(home,/Late dispatch|Lower-page photograph|End notes/);
  const deep=render({map,cameraY,viewHeight});
  assert.match(deep,/Late dispatch/);
  assert.doesNotMatch(deep,/Opening spread|End notes/);
  assert.equal(tagged(deep,"data-source-tag","h1").length,1);
  assert.deepEqual(tags(deep,"img").map(t=>[attr(t,"src"),attr(t,"alt")]),[[png,"Lower-page photograph"]]);
  assert.ok(tagged(deep,"data-page-tile","deep-bridge").length);
  assert.equal(tagged(deep,"data-page-tile",card.id).length,0);
  assert.equal(tags(deep,"canvas").length,0);
  const {top,height}=worldView(deep);
  assert.ok(top>0&&top<=cameraY&&top+height>=cameraY+viewHeight);
  assert.ok(height<map.scene.height/2,"raster and mask surfaces must not cover the whole document");
  assert.equal(render({map,cameraY:0,viewHeight}),home);
});

test("v2 revisits reconstruct the same crater at its global location, including over a formerly fixed ledge",()=>{
  const map=longPage(),viewHeight=526;
  const craters=[{x:124,y:111,r:37},{x:280.5,y:6353.75,r:60}];
  const draw=cameraY=>render({map,viewHeight,cameraY,craters});
  const first=draw(0),lower=draw(6200),shifted=draw(5950);
  assert.notEqual(worldView(lower).top,worldView(shifted).top);
  for(const [html,expected] of [[first,craters[0]],[lower,craters[1]],[shifted,craters[1]]]){
    const {top,height}=worldView(html);
    const first=tagged(html,"class","paper-cut-layer")[0];
    const path=attr(first,"style");
    assert.ok(path.includes("M0 0H1100V"+height+"H0Z"));
    const localY=expected.y-top;
    assert.ok(localY===expected.y-top&&path.includes(craterPath(expected,top)));
    assert.equal((path.match(/H0Z M/g)||[]).length,2,"standard and webkit each have a single visible hole");
    assert.doesNotMatch(html,/url\(#|<mask\b/);
  }
  assert.equal(draw(6200),lower);
  assert.equal(draw(0),first);
});

test("a lost grapheme keeps its original advance, neighboring text, and the paper beneath",()=>{
  const map=longPage(),line=map.scene.nodes[0];
  // One extended grapheme occupies offsets 1..3. The saved room ID addresses
  // that specific occurrence, even when the same letter occurs later.
  Object.assign(line,{text:"Ae\u0301Be\u0301",glyphs:[1,0,13,3,13,24,4,24,39,6,39,50]});
  const fresh=render({map});
  const lost=render({map,damagedGlyphs:[1,1,2**50]});
  const markup=block(lost,"span");
  assert.match(markup,/A<span class="page-lost-ink">e\u0301<\/span>/);
  assert.match(lost,/<\/span>Be\u0301<\/span>/);
  assert.match(css,/\.page-lost-ink\s*\{\s*visibility:\s*hidden/);
  assert.equal(tagged(lost,"class","page-lost-ink").length,1);
  assert.equal(tags(lost,"mask").length,0);
  assert.deepEqual(tagged(lost,"class","page-world-surface"),tagged(fresh,"class","page-world-surface"));
  assert.ok(render({map,damagedGlyphs:[1],craters:[{x:100,y:110,r:60}]}).includes(craterPath({x:100,y:110,r:60})));
});

test("text reproduces source direction, shadows and safe font choices; audio is an inert visual",()=>{
  const map=longPage(),line=map.scene.nodes[0];
  Object.assign(line,{dir:"rtl",shadow:[2,2,10,"#220000"],fontStack:["Sonsie One","url(x)","cursive"]});
  map.scene.nodes.push({kind:"box",tag:"audio",control:"audio",x:102,y:112,w:500,h:54});
  const html=render({map}),style=attr(tagged(html,"data-paint-kind","text")[0],"style");
  assert.match(style,/direction:rtl/);
  assert.match(style,/text-shadow:2px 2px 10px #220000/);
  assert.match(style,/Sonsie One/);
  assert.doesNotMatch(style,/url\(x\)/);
  const audio=tags(html,"audio")[0];
  assert.equal(attr(audio,"src"),undefined);
  assert.equal(attr(audio,"preload"),"none");
  assert.match(attr(audio,"style"),/width:500px;height:54px/);
});


test("a joining-script hit uses the measured visual interval inside the text and keeps the page unmasked",()=>{
  const map=longPage(),line=map.scene.nodes[0];
  Object.assign(line,{text:"سلام",dir:"rtl",w:120,glyphs:[1,69.3,119.5,2,50.1,69.3,3,31,50.2,4,0,31]});
  const lost=render({map,damagedGlyphs:[2]});
  assert.equal(tags(lost,"mask").length,0);
  assert.match(lost,/clip-path:path\(/);
  assert.match(lost,/H31V/);
  assert.match(lost,/M50\.2/);
  assert.match(lost,/سلام/);
  assert.equal(tagged(lost,"class","page-lost-ink").length,0);
});

test("outside bullets use the original line box and font with no extra platform",()=>{
  const map=longPage();
  map.scene.nodes.push({kind:"box",tag:"li",x:850,y:155,w:180,h:24,
    marker:{type:"disc",size:16,weight:400,lineHeight:24,color:"#232323",fontStack:["Open Sans Condensed","sans-serif"]}});
  const html=render({map});
  const marker=tagged(html,"data-page-marker","disc")[0];
  assert.ok(marker);
  assert.match(attr(marker,"style"),/display:list-item/);
  assert.match(attr(marker,"style"),/list-style-position:outside/);
  assert.match(attr(marker,"style"),/line-height:24px/);
  assert.match(attr(marker,"style"),/Open Sans Condensed/);
  assert.equal(tags(html).filter(t=>attr(t,"data-platform")).length,0);
});


test("large overlapping crater fields preserve two stable page ancestors across room and damage updates",()=>{
  const map=webMap(),craters=Array.from({length:120},(_,i)=>({x:160+i/4,y:150+i/3,r:85}));
  for(const n of [0,1,2,3,120]){
    const html=render({map,craters:craters.slice(0,n)});
    assert.equal(tagged(html,"class","paper-cut-layer").length,2);
    assert.equal(tagged(html,"class","page-world-source").length,1);
    assert.equal(tagged(html,"class","page-world-paper").length,1);
    assert.doesNotMatch(html,/url\(#|<mask\b|page-world-rims/);
  }
});

test("the dense-overlap bitmap erases alpha for the union of ragged craters and rectangular damage",()=>{
  // Sample representative pixel centers through the actual painter's compositing
  // operations. An opaque black circle or a source-over draw leaves alpha at one.
  const points=[[150,120],[173,120],[193,120],[215,130],[275,175],[74,120],[400,300]];
  const alpha=points.map(()=>0);
  let shape=[];
  const inPolygon=([x,y])=>{let inside=false;for(let i=0,j=shape.length-1;i<shape.length;j=i++){const [xi,yi]=shape[i],[xj,yj]=shape[j];
    if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)inside=!inside;}return inside;};
  const ctx={globalCompositeOperation:"source-over",scale(){},beginPath(){shape=[];},
    moveTo(x,y){shape.push([x,y]);},lineTo(x,y){shape.push([x,y]);},closePath(){},
    fill(){paint(inPolygon);},
    fillRect(x,y,w,h){paint(([px,py])=>px>=x&&px<x+w&&py>=y&&py<y+h);}
  };
  function paint(inside){points.forEach((p,i)=>{if(inside(p))alpha[i]=ctx.globalCompositeOperation==="destination-out"?0:1;});}
  const canvas={getContext(type){assert.equal(type,"2d");return ctx;},
    toDataURL(type){assert.equal(type,"image/png");assert.equal(this.width,1100);assert.equal(this.height,580);return "data:image/png;base64,sample";}};
  const circle=(x,y,r)=>{const c={x,y,r},reach=craterReach(c);return {left:x-reach,right:x+reach,top:y-reach,bottom:y+reach,points:craterPoints(c)};};
  const cuts=[circle(150,120,65),circle(178,120,65),circle(200,130,65),{left:240,right:282,top:150,bottom:179}];
  assert.equal(alphaMask({createElement:()=>canvas},580,cuts),'url("data:image/png;base64,sample")');
  assert.deepEqual(alpha,[0,0,0,0,0,1,1]);
  assert.equal(canvas.width,1);
  assert.equal(canvas.height,1);
});


const nextMaskTask=()=>new Promise(resolve=>setTimeout(resolve,0));
function maskElement(doc={}){
  const props=new Map();
  return {ownerDocument:doc,style:{setProperty:(key,value)=>props.set(key,value)},props};
}

test("the live mask encodes a PNG asynchronously and switches after the image is decoded",async()=>{
  let done,finishDecode,encoded;
  const calls=[];
  const ctx={scale(){},fillRect(){},beginPath(){},moveTo(...args){calls.push(args);},lineTo(...args){calls.push(args);},closePath(){},fill(){}};
  const canvas={getContext:()=>ctx,toBlob(callback,type){encoded=type;done=callback;}};
  const image={decode:()=>new Promise(resolve=>{finishDecode=resolve;})};
  const doc={createElement:tag=>tag==="canvas"?canvas:image,defaultView:{FileReader:class{
    readAsDataURL(blob){assert.equal(blob.type,"image/png");this.result="data:image/png;base64,test";this.onload();}
  }}};
  const el=maskElement(doc),mask=createPaperMask(el);
  const hole={x:84,y:44,r:20},points=craterPoints(hole);
  mask.update("blast",0,580,[{left:64,top:24,right:104,bottom:64,points}]);
  assert.equal(encoded,undefined);
  await nextMaskTask();
  assert.equal(encoded,"image/png");
  assert.deepEqual(calls,points);
  done(new Blob(["test"],{type:"image/png"}));
  await nextMaskTask();
  assert.equal(canvas.width,1);
  assert.equal(canvas.height,1);
  assert.equal(el.props.get("mask-image"),undefined);
  finishDecode();
  await nextMaskTask();
  assert.equal(el.props.get("mask-image"),'url("data:image/png;base64,test")');
  assert.equal(el.props.get("-webkit-mask-image"),el.props.get("mask-image"));
  mask.dispose();
  assert.equal(el.props.get("mask-image"),"");
});

test("rapid cuts coalesce without exposing an old response or moving a previous hole on scroll",async()=>{
  const el=maskElement(),tasks=[];
  const mask=createPaperMask(el,(_doc,_height,cuts)=>new Promise(resolve=>tasks.push({cuts,resolve})));
  const update=(key,top=0)=>mask.update(key,top,768,[key]);
  update("A");
  update("AB");
  await nextMaskTask();
  assert.deepEqual(tasks.map(t=>t.cuts),[["AB"]]);
  tasks[0].resolve("url(ab)");
  await nextMaskTask();
  assert.equal(el.props.get("mask-image"),"url(ab)");
  update("ABC");
  await nextMaskTask();
  update("ABCD",256);
  update("ABCDE",256);
  assert.match(el.props.get("mask-image"),/^url\(ab\),linear-gradient/);
  assert.equal(el.props.get("mask-position"),"0 -256px,0 0");
  tasks[1].resolve("url(abc)");
  await nextMaskTask();
  assert.doesNotMatch(el.props.get("mask-image"),/url\(abc\)/);
  await nextMaskTask();
  assert.deepEqual(tasks.map(t=>t.cuts),[["AB"],["ABC"],["ABCDE"]]);
  tasks[2].resolve("url(abcde)");
  await nextMaskTask();
  assert.equal(el.props.get("mask-image"),"url(abcde)");
  assert.equal(el.props.get("mask-position"),"");
  update("AB");
  assert.equal(el.props.get("mask-image"),"url(ab)");
  update("later");
  await nextMaskTask();
  update("");
  assert.equal(el.props.get("mask-image"),"");
  mask.dispose();
  tasks[3].resolve("url(later)");
  await nextMaskTask();
  assert.equal(el.props.get("mask-image"),"");
  assert.equal(tasks.length,4);
});

test("Mac Safari cuts the very first blast using a transparent image",()=>{
  const mac="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) ";
  assert.equal(usesSafariPaperAlpha(mac+"Version/18.6 Safari/605.1.15"),true);
  assert.equal(usesSafariPaperAlpha(mac+"Version/26.0 Safari/605.1.15"),true);
  assert.equal(usesSafariPaperAlpha(mac+"Chrome/140.0.0.0 Safari/537.36"),false);
  assert.equal(usesSafariPaperAlpha(mac+"Version/26.0 Chrome/140.0.0.0 Safari/537.36"),false);
});

test("the full bear edition paints each original node independently of which elements support feet",async()=>{
  const map=JSON.parse(await readFile(new URL("../editions/mdn-bears/map.json",import.meta.url),"utf8"));
  const draw=edition=>render({map:edition,viewHeight:edition.scene.height});
  const html=draw(map);
  const paint=tags(html).filter(t=>attr(t,"data-paint-kind"));
  assert.deepEqual(paint.map(t=>attr(t,"data-paint-kind")),map.scene.nodes.map(n=>n.kind));
  for(const [index,node] of map.scene.nodes.entries()){
    const tag=paint[index];
    if(node.kind==="text"){
      const escaped=renderToStaticMarkup(createElement("span",null,node.text)).slice(6,-7);
      assert.ok(html.includes(tag+escaped+"</span>"),"source text run "+index);
    }else if(node.kind==="image"){
      assert.equal(attr(tag,"data-page-image"),String(node.image));
      assert.ok(attr(tag,"src")===map.scene.images[node.image],"original embedded picture "+index);
    }
  }
  const originalIds=new Set(map.scene.nodes.map(n=>n.tileId).filter(Boolean));
  assert.ok(map.tiles.length>0);
  assert.deepEqual(new Set(map.tiles.map(t=>t.id)),originalIds);
  assert.ok(map.tiles.every(t=>/^web-[1-9]\d*$/.test(t.id)));
  const search=map.scene.nodes.find(n=>n.kind==="box"&&n.x===714&&n.y===124.8);
  assert.ok(search?.tileId&&map.tiles.some(t=>t.id===search.tileId));
  assert.equal(attr(paint[map.scene.nodes.indexOf(search)],"data-page-tile"),search.tileId);
  assert.deepEqual(paint.map(t=>attr(t,"data-page-tile")),map.scene.nodes.map(n=>n.tileId));
  const marks=tagged(html,"class","page-support");
  assert.equal(marks.length,originalIds.size);
  assert.deepEqual(new Set(marks.map(mark=>attr(mark,"data-page-support"))),originalIds);
  assert.equal(tagged(html,"class","page-bookmark").filter(t=>!attr(t,"data-page-assist")).length,0);
  const {top}=worldView(html);
  const px=n=>n===0?"0":n+"px";
  let sourceOnly=html;
  for(const mark of marks){
    const tile=map.tiles.find(t=>t.id===attr(mark,"data-page-support"));
    const node=map.scene.nodes.find(n=>n.tileId===tile.id);
    const visibleHeight=node.y+node.h-(node.clip?.[2]??0)-tile.y;
    const corners=node.kind==="image"||node.kind==="box"&&visibleHeight>64;
    assert.equal(attr(mark,"data-top-only"),corners?"true":undefined);
    assert.equal(attr(mark,"style"),"left:"+px(tile.x)+";top:"+px(tile.y-top)+";width:"+px(tile.w)+
      ";height:"+px(corners?Math.min(8,visibleHeight):visibleHeight));
    sourceOnly=sourceOnly.replace(mark+"</span>","");
  }
  for(const mark of tags(sourceOnly).filter(t=>attr(t,"data-page-assist")))sourceOnly=sourceOnly.replace(mark+"</span>","");
  assert.ok(sourceOnly===draw({...map,tiles:[]}),"removing only the contact outlines must restore the exact frozen page");
  assert.doesNotMatch(html,/page-landing|page-world-edges|data-platform=/);
});

test("damage clips the original photograph in world coordinates without replacing its image or moving the article",()=>{
  const map=longPage(),image=map.scene.nodes.find(n=>n.kind==="image"),tile=map.tiles[1];
  Object.assign(tile,{x:image.x,y:image.y,w:image.w,h:image.h});
  image.tileId=tile.id;
  const draw=damage=>render({map,cameraY:6128,viewHeight:570,...damage});
  const plain=draw({});
  const picture=tagged(plain,"data-page-image",String(image.image))[0];
  assert.ok(picture);
  for(const damage of [{craters:[{x:image.x+40,y:image.y+30,r:12}]},{broken:[tile.id]}]){
    const html=draw(damage),{top}=worldView(html);
    assert.ok(html.includes(picture),"keep the same src, size, position and image lookup");
    assert.deepEqual(tagged(html,"data-paint-kind","text"),tagged(plain,"data-paint-kind","text"));
    const layer=tagged(html,"class","paper-cut-layer")[0];
    const expected=damage.craters?craterPath(damage.craters[0],top):
      "M"+image.x+" "+(image.y-top)+"V"+(image.y+image.h-top)+"H"+(image.x+image.w);
    assert.ok(attr(layer,"style").includes(expected));
    assert.ok(html.indexOf(layer)<html.indexOf(picture));
    assert.doesNotMatch(html,/page-world-edges|data-platform=/);
  }
});

test("source overflow clips the outer text box while glyph damage still clips its shaped child",()=>{
  const map=longPage(),line=map.scene.nodes[0];
  Object.assign(line,{text:"سلام",dir:"rtl",w:120,glyphs:[1,69.3,119.5,2,50.1,69.3,3,31,50.2,4,0,31],
    clip:[1.5,12.25,2,0],shadow:[1,1,3,"#223344"]});
  const html=render({map,damagedGlyphs:[2]});
  const outer=tagged(html,"data-page-run","0")[0];
  assert.match(attr(outer,"style"),/width:120px/);
  assert.match(attr(outer,"style"),/clip-path:inset\(1\.5px 12\.25px 2px 0px\)/);
  const inner=tags(html,"span").find(t=>attr(t,"style")?.includes("clip-path:path("));
  assert.ok(inner&&html.indexOf(inner)>html.indexOf(outer));
  assert.match(attr(inner,"style"),/H31V/);
  assert.match(html,/سلام/);
});

function element(localName,x,y,w,h,cs={},children=[],role=null){
  const el={localName,nodeType:1,childNodes:children,getAttribute:key=>key==="role"?role:null,
    closest:()=>null,getBoundingClientRect:()=>({left:x,top:y,width:w,height:h}),
    css:{display:"block",visibility:"visible",backgroundColor:"transparent",...cs}};
  for(const child of children)child.parentElement=el;
  return el;
}

test("a measured control box retains its original paint and only a matching live button gains an outline",()=>{
  const map=longPage();
  const box={kind:"box",tag:"div",control:"field",x:100,y:40,w:140,h:32,
    bg:"#ffffff",border:[[2,"#767676"],null,null,null],clip:[4,18.5,0,2]};
  map.scene.nodes=[box];
  const plain=render({map});
  const sourceBox=tagged(plain,"data-paint-kind","box")[0];
  assert.match(attr(sourceBox,"style"),/left:100px;top:40px;width:140px;height:32px/);
  assert.match(attr(sourceBox,"style"),/border-top:2px solid #767676/);
  assert.match(attr(sourceBox,"style"),/clip-path:inset\(4px 18\.5px 0px 2px\)/);
  const intactButton={kind:"box",tag:"div",x:300,y:20,w:80,h:25,bg:"#333333",control:"button"};
  map.scene.nodes.push(intactButton);
  const normal=render({map});
  intactButton.tileId="web-99";
  map.tiles=[{...card,id:intactButton.tileId,x:300,y:20,w:80,h:25}];
  const active=render({map});
  assert.equal(tagged(active,"data-page-tile",intactButton.tileId).length,1);
  const [mark]=tagged(active,"data-page-support",intactButton.tileId);
  assert.ok(mark);
  assert.equal(active.replace(mark+"</span>","").replace(' data-page-tile="web-99"',''),normal);
  assert.equal(tagged(normal,"data-paint-kind","box").length,2);
  assert.doesNotMatch(normal,/<button|<input|page-bookmark|data-platform=/);
});

test("source overflow keeps the original fitted photo rectangle and composes with blast damage",()=>{
  const map=longPage(),photo=map.scene.nodes.find(n=>n.kind==="image");
  Object.assign(photo,{fit:"cover",position:"25% 75%",clip:[5,40.5,7.25,2]});
  const draw=damage=>render({map,cameraY:6150,viewHeight:570,...damage});
  const plain=draw({}),image=tagged(plain,"data-page-image","0")[0],style=attr(image,"style");
  assert.match(style,/left:180px;top:6370px;width:312px;height:95px/);
  assert.match(style,/clip-path:inset\(5px 40\.5px 7\.25px 2px\)/);
  assert.match(style,/object-fit:cover;object-position:25% 75%/);
  assert.equal(attr(image,"src"),png);
  const damaged=draw({craters:[{x:245,y:6395,r:20}]});
  assert.ok(damaged.includes(image));
  assert.ok(attr(tagged(damaged,"class","paper-cut-layer")[0],"style").includes(craterPath({x:245,y:6395,r:20},worldView(damaged).top)));
  photo.clip=[0,"url(https://example.test/bad)",0,0];
  const unsafe=draw({});
  assert.equal(tagged(unsafe,"data-page-image","0").length,0);
  assert.doesNotMatch(unsafe,/example\.test\/bad/);
});

test("a narrow live edge stops at its own source, and the lower photo mounts only near the camera",()=>{
  const map=longPage(),photo=map.scene.nodes.find(n=>n.kind==="image");
  const box={kind:"box",tag:"div",x:100,y:30,w:150,h:35,bg:"#ddddee",tileId:"web-1"};
  const unselected={...box,x:250,tileId:undefined};
  const mismatched={...box,tileId:"web-3",y:160};
  photo.tileId="web-2";
  map.scene.nodes=[box,unselected,mismatched,photo];
  map.tiles=[{...card,id:"web-1",x:110,y:30,w:100,h:24},
    {...card,id:"web-2",x:photo.x,y:photo.y,w:photo.w,h:24},
    {...card,id:"web-3",x:220,y:160,w:120,h:24}];
  const top=render({map,cameraY:0,viewHeight:580});
  assert.deepEqual(tagged(top,"class","page-support").map(t=>attr(t,"data-page-support")),["web-1"]);
  assert.equal(attr(tagged(top,"data-page-support","web-1")[0],"style"),"left:110px;top:30px;width:100px;height:35px");
  const low=render({map,cameraY:6200,viewHeight:450});
  assert.deepEqual(tagged(low,"class","page-support").map(t=>attr(t,"data-page-support")),["web-2"]);
  assert.equal(attr(tagged(low,"data-page-support","web-2")[0],"data-top-only"),"true");
  assert.ok(tagged(low,"data-page-image",String(photo.image)).length);
});

test("a relay outline follows the supported phrase, retaining the original line and the same material cuts as feet",()=>{
  const map=longPage(),[original]=map.scene.nodes;
  const tile={...card,id:"web-91",x:130,y:82,w:60,h:20};
  const node={...original,tileId:tile.id,relay:true,tileGlyphs:[1,3],kind:"text",x:100,y:80,w:120,h:40,
    clip:[2,0,5,0],text:"ABCD",glyphs:[1,0,30,2,30,60,3,60,90,4,90,120]};
  map.scene.nodes=[node,{...node,tileId:undefined,relay:undefined,tileGlyphs:undefined,y:300,text:"Body"}];
  map.tiles=[tile];
  const draw=damage=>render({map,...damage});
  const plain=draw({}),frame=html=>tagged(html,"data-page-support",tile.id)[0];
  assert.equal(tagged(plain,"class","page-support").length,1);
  assert.equal(attr(frame(plain),"style"),"left:130px;top:82px;width:60px;height:33px");
  assert.equal(frame(draw({damagedGlyphs:[0]})),frame(plain),"a hit outside this phrase cannot cut this frame");
  const partial=draw({damagedGlyphs:[1]});
  assert.match(attr(frame(partial),"style"),/M30 -40H60V73H30Z/);   // with room for the mossy lip above and below
  assert.equal(frame(draw({damagedGlyphs:[1,2]})),undefined);
  const cut=draw({craters:[{x:166,y:tile.y-LIP_LIFT,r:8}]});
  assert.match(attr(frame(cut),"style"),/M0 -40H28V73H0Z M44 -40H60V73H44Z/);
  assert.ok(cut.indexOf(tagged(cut,"class","paper-cut-layer")[0])<cut.indexOf(frame(cut)));
  assert.deepEqual(tagged(cut,"data-page-run","0"),tagged(plain,"data-page-run","0"));
  assert.equal(frame(draw({craters:[{x:160,y:tile.y-LIP_LIFT,r:32}]})),undefined);
  assert.equal(frame(draw({broken:[tile.id]})),undefined);
  assert.ok(plain.includes("ABCD")&&plain.includes("Body"));
  assert.match(css,/\.viewport\[aria-hidden=["']?true["']?\]\s+\.page-support\s*\{[^}]*display:\s*none/);
  assert.doesNotMatch(css.match(/\.page-support\s*\{[^}]*\}/)?.[0]??"",/background/i);
});

test("a hit below a raised support leaves the visible standing edge, a hit through it removes the edge",()=>{
  const map=longPage();
  const tile={...card,id:"web-1",x:100,y:130,w:60,h:16};
  const step={...tile,id:"step-1",x:220};
  map.tiles=[tile,step];
  map.scene.nodes=[{kind:"box",tag:"div",tileId:tile.id,x:tile.x,y:tile.y,w:tile.w,h:tile.h,bg:"#ffffff"}];
  const foot=tile.y-LIP_LIFT;
  for(const [surfaceY,solid] of [[tile.y,true],[foot,false]]){
    const craters=[{kind:"line",x:80,x2:300,y:surfaceY,r:4}];
    const geometry=layout({map,craters}),html=render({map,craters});
    for(const [surface,attribute] of [[tile,"data-page-support"],[step,"data-page-step"]]){
      assert.equal(Number.isFinite(landingY(geometry,surface.x+30,foot-1,foot+1,3)),solid);
      assert.equal(tagged(html,attribute,surface.id).length,Number(solid));
    }
  }
});

test("a visible raised edge survives the transition between camera bands on a long page",()=>{
  const map=longPage(), viewHeight=512;
  const support={...card,id:"web-1",x:130,y:770,w:80,h:16};
  const step={...support,id:"step-1",x:290};
  const distant={...step,id:"step-2",y:8000};
  map.tiles=[support,step,distant];
  map.scene.nodes=[{kind:"box",tag:"div",tileId:support.id,x:support.x,y:support.y,w:support.w,h:support.h}];
  for(const scrollY of [255,256,255]){
    const cameraY=256*Math.floor(scrollY/256);
    const html=render({map,cameraY,viewHeight});
    assert.ok(support.y-LIP_LIFT<scrollY+viewHeight);
    assert.ok(tagged(html,"data-page-support",support.id).length);
    assert.ok(tagged(html,"data-page-step",step.id).length);
    assert.equal(tagged(html,"data-page-step",distant.id).length,0);
  }
});

test("assist steps are drawn as moss strips wherever a ledge has no comfortable climb back up",()=>{
  const map=longPage();
  const html=render({map,cameraY:0,viewHeight:map.scene.height});
  const marks=tags(html).filter(t=>attr(t,"data-page-assist"));
  assert.ok(marks.every(t=>/^assist-\d+$/.test(attr(t,"data-page-assist"))&&attr(t,"class")==="page-bookmark"));
});

test("supplemental bookmarks occupy their physical top, share the blast cut, and disappear without erasing the page",()=>{
  const map=longPage(),image=map.scene.nodes.find(n=>n.kind==="image");
  const step={...card,id:"step-12",x:image.x+22.5,y:image.y+15,w:83,h:14};
  map.tiles.push(step,{...step,id:"step-21",y:130,h:5},{...step,id:"step-01"},
    {...step,id:"step-0"},{...step,id:"step-12-caption"},{...step,id:"source-heading"});
  const draw=(y,damage={})=>render({map,cameraY:y,viewHeight:350,...damage});
  const upper=draw(0);
  assert.deepEqual(tags(upper).map(t=>attr(t,"data-page-step")).filter(Boolean),["step-21"]);
  assert.match(attr(tagged(upper,"data-page-step","step-21")[0],"style"),/height:5px/);
  for(const y of [5910,6360]){
    const html=draw(y),{top}=worldView(html),mark=tagged(html,"data-page-step",step.id)[0];
    assert.deepEqual(tags(html).map(t=>attr(t,"data-page-step")).filter(Boolean),[step.id]);
    assert.equal(attr(mark,"style"),"left:"+step.x+"px;top:"+(step.y-top)+"px;width:83px;height:8px");
    const crater={x:step.x+35,y:step.y,r:20};
    const hit=draw(y,{craters:[crater]});
    const clip=tagged(hit,"class","paper-cut-layer")[0];
    assert.ok(attr(clip,"style").includes(craterPath(crater,top)));
    const surviving=tagged(hit,"data-page-step",step.id)[0];
    assert.ok(surviving&&hit.indexOf(clip)<hit.indexOf(surviving));
    assert.match(attr(surviving,"style"),/M0 -40H19V48H0Z M51 -40H83V48H51Z/);
    assert.deepEqual(tagged(hit,"data-paint-kind","image"),tagged(html,"data-paint-kind","image"));
    const broken=draw(y,{broken:[step.id]});
    assert.equal(tagged(broken,"data-page-step",step.id).length,0);
    assert.deepEqual(tagged(broken,"class","paper-cut-layer"),tagged(html,"class","paper-cut-layer"),
      "removing a separate bookmark must leave the photo beneath it intact");
  }
  assert.match(css,/\.viewport\[aria-hidden=["']?true["']?\]\s+\.page-bookmark\s*\{[^}]*display:\s*none/);
});

test("a translucent overlay stays on the photograph with its measured gradient, border and shadow even after a crater",()=>{
  const map=longPage(),overlay={kind:"box",tag:"div",x:100,y:40,w:200,h:75,bg:"#a0a0a0",ink:"#10101055",
    gradient:{angle:180,stops:[[0,"#00000000"],[100,"#00000080"]]},
    border:[[1,"#aaaaaa","#22222244"],null,null,null],shadows:[[0,3,8,0,"#00000050",false]]};
  map.scene.nodes=[{kind:"image",tag:"img",x:100,y:40,w:200,h:75,image:0,fit:"fill",position:"50% 50%"},overlay];
  map.scene.images=[png];
  for(const craters of [[],[{x:160,y:80,r:15}]]){
    const html=render({map,craters});
    const [picture]=tagged(html,"data-paint-kind","image"),[panel]=tagged(html,"data-paint-kind","box");
    assert.ok(picture&&panel&&html.indexOf(picture)<html.indexOf(panel));
    const css=attr(panel,"style");
    assert.match(css,/background-color:#10101055/);
    assert.match(css,/background-image:linear-gradient\(180deg, #00000000 0%, #00000080 100%\)/);
    assert.match(css,/1px solid #22222244/);
    assert.match(css,/box-shadow:0px 3px 8px 0px #00000050/);
  }
});


test("the measured baseline enters the room only with valid source glyphs, while earlier scenes retain their original text",()=>{
  const node={kind:"text",tag:"p",text:"AVA",size:32,w:86,h:43,x:104,y:192,
    color:"#112233",family:"Georgia",weight:400,glyphs:[1,0,22,2,20,50,3,56,80]};
  const map=longPage();
  const checked=run=>checkedScene({...map.scene,images:[],nodes:[run]},new Set());
  assert.equal(checked(node).nodes[0].baseline,undefined);
  for(const invalid of [-.1,44,Infinity,"17"])assert.throws(()=>checked({...node,baseline:invalid}));
  assert.throws(()=>checked({...node,baseline:33,glyphs:undefined}));
  map.scene=checked({...node,baseline:33});
  assert.match(render({map}),/<text x="0 20 56" y="33"/);
  assert.match(render({map,damagedGlyphs:[1]}),/A<tspan visibility="hidden">V<\/tspan>A/);
  map.scene=checked(node);
  assert.doesNotMatch(render({map}),/page-positioned-text/);
});
