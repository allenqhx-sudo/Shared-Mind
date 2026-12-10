import test from "node:test";
import assert from "node:assert/strict";
import {normalizeSkin,SKIN_WIDTH,SKIN_HEIGHT,SKIN_INDEXES} from "./skin.mjs";
import {reporter,objects} from "./drawing.mjs";
import {ORIGINAL} from "./hero.mjs";

function character(){
  const pixels=Array(SKIN_WIDTH*SKIN_HEIGHT).fill(".");
  const block=(x,y,w,h,color)=>{
    for(let row=y;row<y+h;row++)for(let col=x;col<x+w;col++)pixels[row*SKIN_WIDTH+col]=color;
  };
  block(8,2,8,8,"0");block(8,10,7,14,"0");block(0,17,9,2,"1");
  block(8,24,2,7,"2");block(13,24,2,7,"3");
  return {v:1,palette:["#423451","#ea7133","#305cca","#bc4b80"],pixels:pixels.join("")};
}

// Capture fills in world coordinates so facing and foot placement are checked
// at the canvas boundary, not by inspecting the frame-building implementation.
function probe(){
  let sx=1,sy=1,tx=0,ty=0;
  const stack=[],fills=[],rotations=[];
  return {
    fills,rotations,clearRect(){},fillText(){},
    save(){stack.push([sx,sy,tx,ty]);},restore(){[sx,sy,tx,ty]=stack.pop();},
    scale(x,y){sx*=x;sy*=y;},translate(x,y){tx+=sx*x;ty+=sy*y;},rotate(a){rotations.push(a);},
    fillRect(x,y,w,h){
      const left=tx+sx*x,right=tx+sx*(x+w);
      fills.push({color:this.fillStyle,x:Math.min(left,right),y:ty+sy*y,w:Math.abs(right-left),h:sy*h});
    }
  };
}

test("a skin has exactly 816 palette indices and owns its canonical colour table",()=>{
  assert.equal(SKIN_WIDTH,24);assert.equal(SKIN_HEIGHT,34);assert.equal(SKIN_INDEXES,"0123456789abcdefghijklmnopqrstuv");
  const source=character();source.palette[1]="#EA7133";source.photo="ignore";
  const result=normalizeSkin(source);
  assert.deepEqual(Object.keys(result).sort(),["palette","pixels","v"]);
  assert.equal(result.palette[1],"#ea7133");
  assert.equal(result.pixels,source.pixels);
  source.palette[1]="#000000";assert.equal(result.palette[1],"#ea7133");
  const limit={v:1,palette:Array(32).fill("#234567"),pixels:SKIN_INDEXES+".".repeat(784)};
  assert.deepEqual(normalizeSkin(limit),limit);
});

test("invalid, invisible and out-of-palette pixels fall back to the default reporter",()=>{
  const valid=character();
  for(const data of [null,{},[],{v:2},{palette:[]},{palette:["#abc"]},{palette:["red"]},{palette:Array(2)},
    {palette:Array(33).fill("#334455")},{pixels:".".repeat(816)},{pixels:"0".repeat(815)},
    {pixels:"0".repeat(817)},{pixels:".".repeat(815)+"4"},{pixels:".".repeat(815)+"🟡"},
    {pixels:".".repeat(815)+"w"},{pixels:".".repeat(815)+"\n"}]){
    const skin=data===null||Array.isArray(data)||!Object.keys(data).length?data:{...valid,...data};
    assert.equal(normalizeSkin(skin),null);
  }
  const original=probe(),invalid=probe();
  reporter(original,40,70,"#387e90");reporter(invalid,40,70,"#387e90",1,0,1,0,{...valid,v:2});
  assert.deepEqual(invalid.fills,original.fills);
});

test("the generated silhouette, tail and soles mirror together while the stock pistol stays in the hand",()=>{
  const skin=character(),x=80,y=70;
  const idle=probe(),left=probe(),walking=probe(),oppositeStep=probe();
  reporter(idle,x,y,"#111111",1,0,1,0,skin);reporter(left,x,y,"#111111",-1,0,1,0,skin);
  reporter(walking,x,y,"#111111",1,Math.PI/2,1,0,skin);
  reporter(oppositeStep,x,y,"#111111",1,-Math.PI/2,1,0,skin);
  const part=(c,color)=>c.fills.filter(f=>f.color===color);
  const base=(c,color)=>Math.max(...part(c,color).map(f=>f.y+f.h));
  const tail=part(idle,skin.palette[1]),mirrorTail=part(left,skin.palette[1]);
  assert.ok(tail.length>0&&tail.every(f=>f.x<x));
  assert.equal(mirrorTail[0].x,2*x-tail[0].x-tail[0].w);
  assert.deepEqual(part(walking,skin.palette[1]),tail);
  assert.equal(base(idle,skin.palette[2]),y);assert.equal(base(idle,skin.palette[3]),y);
  assert.equal(base(walking,skin.palette[2]),y);assert.ok(base(walking,skin.palette[3])<y);
  assert.ok(base(oppositeStep,skin.palette[2])<y);assert.equal(base(oppositeStep,skin.palette[3]),y);
  const [pistol]=part(idle,"#a9b5ad");
  assert.equal(pistol.x,x+14);assert.equal(pistol.y,y-19);
  assert.equal(part(left,"#a9b5ad")[0].x,x-21);
});

test("each room actor and launch echo uses the matching skin; only the throwing arm lifts with a fresh grenade",()=>{
  const skin=character(),skins=new Map([["guest",skin]]),c=probe();
  const fresh={players:[
    {id:"me",x:100,y:100,dx:0,dy:0,face:1,ground:true,lives:3,color:"#be9911"},
    {id:"guest",x:200,y:100,dx:0,dy:0,face:1,ground:true,lives:3,color:"#387e90",flipTime:.21,flipDir:1}
  ],bombs:[{owner:"guest",x:223,y:80,fuse:.95}],
  launchEchoes:[{actor:"guest",x:290,y:115,dx:220,dy:0,color:"#387e90",opacity:.2}]};
  objects(c,fresh,0,"me",0,false,undefined,skins);
  const tails=c.fills.filter(f=>f.color===skin.palette[1]);
  assert.ok(tails.some(f=>f.x>160&&f.x<200));assert.ok(tails.some(f=>f.x>250));
  assert.ok(tails.every(f=>f.x>150));
  assert.ok(c.rotations.includes(Math.PI));
  const pistols=c.fills.filter(f=>f.color==="#a9b5ad");
  assert.ok(pistols.every(f=>f.x>150));assert.ok(pistols.some(f=>f.x===214&&f.y===78));
  assert.ok(c.fills.some(f=>f.color===ORIGINAL.L&&f.x>100&&f.x<125));
  const settled=probe();fresh.bombs[0].fuse=.65;
  objects(settled,fresh,0,"me",0,true,undefined,skins);
  assert.deepEqual(settled.rotations,[]);
  assert.ok(settled.fills.some(f=>f.color==="#a9b5ad"&&f.x===214&&f.y===81));
});

test("after one rasterization each pose costs one atlas blit for the skin",()=>{
  let builds=0,atlasPaints=0;
  const previous=Object.getOwnPropertyDescriptor(globalThis,"OffscreenCanvas");
  globalThis.OffscreenCanvas=class {constructor(){builds++;}getContext(){return {fillRect(){atlasPaints++;}};}};
  try{
    const c=probe(),blits=[],skin=character();c.drawImage=(...args)=>blits.push(args);
    reporter(c,0,0,"#fff",1,0,1,0,skin);
    const first=atlasPaints;
    for(const walk of [Math.PI/2,-Math.PI/2,0,2])reporter(c,0,0,"#fff",1,walk,1,0,skin);
    assert.equal(builds,1);assert.ok(first>0);assert.equal(atlasPaints,first);
    assert.equal(blits.length,5);assert.equal(new Set(blits.map(b=>b[0])).size,1);
    assert.equal(new Set(blits.map(b=>b[1])).size,3);assert.equal(c.imageSmoothingEnabled,false);
  }finally{if(previous)Object.defineProperty(globalThis,"OffscreenCanvas",previous);else delete globalThis.OffscreenCanvas;}
});

const heroPlayer=(extra={})=>({id:"me",x:100,y:100,dx:0,dy:0,face:1,ground:true,lives:3,color:"#497fc4",...extra});
const has=(c,color)=>c.fills.some(f=>f.color===color);

test("the default character tints only its cloak with the player colour and stands on its feet",()=>{
  const blue=probe(),red=probe();
  reporter(blue,100,100,"#497fc4");reporter(red,100,100,"#db573c");
  const cloak={blue:"#3b4975",red:"#8b332a"};
  const others=c=>c.fills.filter(f=>f.color!==cloak.blue&&f.color!==cloak.red);
  assert.ok(has(blue,cloak.blue)&&!has(blue,cloak.red));
  assert.ok(has(red,cloak.red)&&!has(red,cloak.blue));
  assert.deepEqual(others(blue),others(red));
  assert.ok(!has(blue,ORIGINAL.R));
  assert.equal(Math.max(...blue.fills.map(f=>f.y+f.h)),100);
  for(const key of ["D","L","K"])assert.ok(has(blue,ORIGINAL[key]));
});

test("the default character turns with its facing and its gun points the same way as its shots",()=>{
  const right=probe(),left=probe();
  reporter(right,100,100,"#497fc4",1);reporter(left,100,100,"#497fc4",-1);
  const gun=c=>c.fills.filter(f=>f.color===ORIGINAL.M);
  assert.ok(gun(right).every(f=>f.x>105));assert.ok(gun(left).every(f=>f.x<95));
});

test("the room picks the pose: a fresh shot raises the gun with a muzzle ring, the air shows the cape",()=>{
  const idle=probe(),firing=probe(),air=probe(),old=probe();
  objects(idle,{players:[heroPlayer()]},0,"",0,true);
  objects(firing,{players:[heroPlayer()],shots:[{owner:"me",x:118,y:85,v:720}]},0,"",0,true);
  objects(old,{players:[heroPlayer()],shots:[{owner:"me",x:330,y:85,v:720}]},0,"",0,true);
  objects(air,{players:[heroPlayer({ground:false,dy:-200})]},0,"",0,true);
  const ring=c=>c.fills.filter(f=>f.color===ORIGINAL.M&&f.x>108&&f.x<130&&f.y<95);
  assert.ok(ring(firing).length>ring(idle).length+4);
  assert.equal(ring(old).length,ring(idle).length);
  assert.ok(has(air,"#363457")&&has(air,ORIGINAL.L));
  assert.ok(Math.min(...air.fills.map(f=>f.x))<Math.min(...idle.fills.map(f=>f.x))-8);
  assert.ok(has(idle,ORIGINAL.L));
});

test("shots are magenta bolts that point along their flight",()=>{
  const c=probe();
  objects(c,{players:[],shots:[{x:300,y:80,v:720},{x:600,y:80,v:-720}]},0,"",0,true);
  const bolts=c.fills.filter(f=>f.color===ORIGINAL.M);
  assert.ok(bolts.some(f=>f.x<300)&&bolts.every(f=>f.x<310||f.x>560));
  assert.ok(c.fills.some(f=>f.color===ORIGINAL.w&&f.x<300&&f.x>290));
  assert.ok(c.fills.some(f=>f.color===ORIGINAL.w&&f.x>600&&f.x<610));
});

test("the double jump curls the character into a ball that spins a quarter turn at a time around its middle",()=>{
  const c=probe(),flip=probe();
  objects(flip,{players:[heroPlayer({ground:false,flipTime:.3,flipDir:1})]},0,"",0,false);
  assert.equal(flip.rotations.length,1);
  assert.equal(flip.rotations[0]%(Math.PI/2),0);
  objects(c,{players:[heroPlayer({ground:false,flipTime:.3,flipDir:1})]},0,"",0,true);
  const ys=c.fills.map(f=>f.y),xs=c.fills.map(f=>f.x);
  assert.equal(Math.min(...ys),100-30);assert.equal(Math.max(...c.fills.map(f=>f.y+f.h)),100-6);
  assert.equal(Math.min(...xs),100-12);assert.equal(Math.max(...c.fills.map(f=>f.x+f.w)),100+12);
  assert.ok(has(c,ORIGINAL.P)&&has(c,ORIGINAL.L));
});

test("bombs are the grey-and-white grenade whose magenta core blinks, sitting on their physics shape",()=>{
  const lit=probe(),dark=probe();
  objects(lit,{players:[],bombs:[{x:200,y:100,fuse:.95}]},0,"",0,true);
  objects(dark,{players:[],bombs:[{x:200,y:100,fuse:.75}]},0,"",0,true);
  assert.ok(has(lit,ORIGINAL.M)&&has(lit,ORIGINAL.L)&&has(lit,ORIGINAL.K));
  assert.ok(!has(dark,ORIGINAL.M)&&has(dark,ORIGINAL.L));
  assert.equal(Math.max(...lit.fills.filter(f=>f.color!==ORIGINAL.M).map(f=>f.y+f.h)),105);
});

test("a blast sweeps a magenta ring out to the blast radius with a white flash first",()=>{
  const early=probe(),late=probe();
  objects(early,{players:[],bursts:[{id:1,kind:"blast",x:300,y:300,life:.44}]},0,"",0,true);
  objects(late,{players:[],bursts:[{id:1,kind:"blast",x:300,y:300,life:.05}]},0,"",0,true);
  assert.ok(has(early,ORIGINAL.w)&&has(early,ORIGINAL.M));
  const reach=c=>Math.max(...c.fills.filter(f=>f.color===ORIGINAL.M).map(f=>f.x+f.w))-300;
  assert.ok(reach(early)<60);assert.ok(reach(late)>110&&reach(late)<=140);
});

test("a fresh crater blazes along its floor, then dies down to a few flames that keep burning; old craters only smoulder",async()=>{
  const {FLAME_SECONDS}=await import("./bomb-art.mjs");
  const old={x:100,y:200,r:85},fresh={x:500,y:200,r:85},at=t=>{const c=probe();objects(c,{players:[],craters:t<5000.5?[old]:[old,fresh]},t,"",0,true);return c;};
  const flames=(c,lo,hi)=>c.fills.filter(f=>(f.color===ORIGINAL.P||f.color===ORIGINAL.M)&&f.x>lo&&f.x<hi);
  const first=at(5000);
  const oldStart=flames(first,0,250).length;assert.ok(oldStart>0);
  at(5000.5);const blazing=flames(at(5001),400,600);
  assert.ok(blazing.length>40);assert.ok(blazing.every(f=>f.y>200&&f.y<300));
  let t=5001;while(t<5000.5+FLAME_SECONDS+3){t+=.5;at(t);}
  const later=at(t),embers=flames(later,400,600).length;
  assert.ok(embers>0&&embers<blazing.length/2);
  assert.ok(flames(later,0,250).length>0);   // the old crater keeps smouldering too
});

test("a shot hit flashes a small magenta ring with white sparks",()=>{
  const c=probe();
  objects(c,{players:[],bursts:[{id:4,kind:"ink",x:300,y:200,life:.2}]},0,"",0,true);
  assert.ok(has(c,ORIGINAL.M)&&has(c,ORIGINAL.w));
  assert.ok(!has(c,"#ffe5a0")&&!has(c,"#e77350"));
  assert.ok(c.fills.every(f=>Math.abs(f.x-300)<40&&Math.abs(f.y-200)<40));
});

test("a crater's ragged outline hugs its circle, is the same everywhere and runs counterclockwise",async()=>{
  const {craterPoints,craterRadius,craterReach}=await import("./crater-shape.mjs");
  const crater={x:400,y:300,r:85},points=craterPoints(crater);
  assert.deepEqual(craterPoints({...crater}),points);
  assert.notDeepEqual(craterPoints({x:401,y:300,r:85}),points);
  const radii=points.map(([x,y])=>Math.hypot(x-400,y-300));
  assert.ok(radii.every(r=>r>85*0.9&&r<=craterReach(crater)));
  assert.ok(Math.max(...radii)-Math.min(...radii)>6);
  let area=0;points.forEach(([x,y],i)=>{const [u,v]=points[(i+1)%points.length];area+=x*v-u*y;});
  assert.ok(area<0);   // negative shoelace area in y-down coordinates: counterclockwise on screen
  assert.ok(Math.abs(craterRadius(crater,Math.PI/2)-85)<85*0.09);
});

test("platform lips: a tiling middle strip, a hanging-moss strip and two rounded end caps, all the same height",async()=>{
  const {platformPieces,LIP_ABOVE,LIP_BELOW,DRIP_ROWS,CAP_COLS,STRIP_COLS,PLATFORM_THEMES}=await import("./platform-art.mjs");
  const p=platformPieces(),h=LIP_ABOVE+LIP_BELOW;
  assert.equal(p.strip.length,h);assert.equal(p.left.length,h);assert.equal(p.right.length,h);
  assert.equal(p.drips.length,h+DRIP_ROWS);
  assert.ok(p.strip.every(r=>r.length===STRIP_COLS)&&p.left.every(r=>r.length===CAP_COLS));
  const keys=new Set([...p.strip,...p.drips,...p.left,...p.right].join(""));keys.delete(".");
  assert.ok([...keys].every(k=>k in PLATFORM_THEMES.moss));
  assert.ok(p.drips.slice(h).some(r=>/[GL]/.test(r)),"moss hangs below");
  assert.ok(p.left.slice(0,2).every(r=>r[0]==="."),"the left cap is rounded");
});

test("page platforms and the steps between them rise together, other tiles stay", async () => {
  const {layout, LIP_LIFT} = await import("./arena.mjs");
  const map = {scene: {version: 2}, tiles: [{id: "web-1", x: 0, y: 300, w: 100, h: 20}, {id: "step-2", x: 150, y: 200, w: 40, h: 8}, {id: "floor", x: 0, y: 600, w: 900, h: 20}]};
  const r = {map, craters: [], broken: [], damagedGlyphs: []};
  const t = Object.fromEntries(layout(r).map(x => [x.id, x]));
  assert.equal(t["web-1"].y, 300 - LIP_LIFT);
  assert.equal(t["step-2"].y, 200 - LIP_LIFT);
  assert.equal(t.floor.y, 600);
  assert.equal(t["web-1"].y - t["step-2"].y, 100);
});
