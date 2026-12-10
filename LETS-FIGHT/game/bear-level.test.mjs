import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import map from "../editions/mdn-bears/map.json" with {type:"json"};
import {advance, CAP, colors, emptyRoom, enter, landingY, layout, LIP_LIFT, STEP} from "./arena.mjs";
import {checkedScene,fullPageLimits} from "../src/room-scene.mjs";
import {layoutDocumentPlatforms} from "../src/import-map-layout.mjs";
import {finishDocumentMap} from "../src/import-map.mjs";

const sha = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const sources = map.scene.nodes.filter(n=>
  (n.kind==="text" && /^h[1-3]$/.test(n.tag) && n.text.trim()) || n.kind==="image"
);
const photos = sources.filter(n=>n.kind==="image");
function match() {
  const r=emptyRoom(0,map);
  for (let i=0;i<CAP;i++) enter(r,"p"+i,colors[i],"s"+i,0);
  advance(r,25);
  advance(r,5025);
  assert.equal(r.phase,"fight");
  return r;
}
function tick(r,p,keys) {
  const time=r.time+STEP*1000;
  advance(r,time,[{id:p.id,seat:p.seat,serial:p.seq+1,seen:time,input:JSON.stringify(keys)}]);
}
// Where people stand on a page support: on its moss, LIP_LIFT above the element.
const standing = map.tiles.map(t=>({...t,y:t.y-LIP_LIFT,h:t.h+LIP_LIFT}));
function ledge(node) {
  return standing.find(t=>t.id===node.tileId);
}

test("the default edition is a fresh import of its original eleven anchors and 111 paint nodes",async()=>{
  const ids=new Set(map.tiles.map(t=>t.id));
  assert.equal(ids.size,map.tiles.length);
  assert.ok(map.tiles.every(t=>/^web-\d+$/.test(t.id)));
  const originalTiles=map.tiles.filter(t=>Number(t.id.slice(4))<=17);
  // The original fifteen supports retain their measured geometry and IDs.
  assert.equal(sha(originalTiles),"06830deaef2bfae70c880d6334100efb783313a4e77b96a060e1cde26770b529");
  checkedScene(map.scene,ids);
  assert.equal(photos.length,2);
  assert.equal(sources.length,11);
  const owners=map.scene.nodes.filter(n=>n.tileId);
  assert.deepEqual(new Set(owners.map(n=>n.tileId)),ids);
  for(const n of owners){
    const t=map.tiles.find(t=>t.id===n.tileId);
    assert.ok(t.x>=Math.floor(n.x)&&t.x+t.w<=Math.ceil(n.x+n.w));
    assert.equal(t.y,Math.round(n.y));
    if(n.tileGlyphs){
      const [first,end]=n.tileGlyphs;
      assert.ok(n.kind==="text"&&first>=0&&end>first&&end<=n.glyphs.length/3);
      const cells=Array.from({length:end-first},(_,i)=>3*(first+i));
      const x=Math.min(...cells.map(i=>n.x+n.glyphs[i+1]));
      const right=Math.max(...cells.map(i=>n.x+n.glyphs[i+2]));
      assert.ok(Math.abs(t.x-x)<=1&&Math.abs(t.x+t.w-right)<=1);
    }
  }

  // Rebuild the original DOM measurements even for headings that were thinned.
  // These source anchors have no explicit borders; capture uses 35% black
  // over the paint behind the type or image for their default border color.
  const paint=map.scene.nodes.map(({tileId,relay,tileGlyphs,...n})=>n);
  const scene={...map.scene,nodes:paint};
  // Group membership and field/button roles do not paint any pixels.
  const visualNodes=paint.map(n=>{
    if(n.control!=="field"&&n.control!=="button")return n;
    const {control,formGroup,...visual}=n;
    return visual;
  });
  assert.equal(sha({...scene,nodes:visualNodes}),"46ecbd2aefb37a92c0e409d59e9878bb26aaf3da9d8f1282cf86ff7af58ff281");
  const features=sources.map((n,i)=>{
    const index=map.scene.nodes.indexOf(n);
    const backing=paint.slice(0,index).reverse().find(b=>b.kind==="box"&&b.bg&&
      b.x<=n.x&&b.y<=n.y&&b.x+b.w>=n.x+n.w&&b.y+b.h>=n.y+n.h);
    const background=backing?.bg??scene.background;
    const borderColor=background.replace(/[a-f0-9]{2}/gi,v=>Math.round(parseInt(v,16)*.65).toString(16).padStart(2,"0"));
    return {id:"f"+i,kind:n.kind==="image"?"image":"heading",x:n.x,y:n.y,w:n.w,h:n.h,
      title:n.text??"Image",color:n.color??"#000000",background,borderColor};
  });
  const {tiles,featureTiles}=layoutDocumentPlatforms(features,{
    pageWidth:scene.width,pageHeight:scene.height
  },fullPageLimits);
  sources.forEach((n,i)=>{paint[map.scene.nodes.indexOf(n)].tileId=featureTiles.get(features[i].id);});
  const original=structuredClone(scene);
  const measured=tiles.map(({featureId,...edge})=>edge);
  assert.deepEqual(await finishDocumentMap(map.source,map.title,measured,scene),map);
  assert.deepEqual(scene,original);
  assert.equal(map.id,"web-"+sha({...map,id:"web-0000000000000000"}).slice(0,16));
});

test("eight players spawn on distinct supported seats with headroom in the opening part of the route",()=>{
  const r=match(), players=Object.values(r.people);
  for(const p of players){
    assert.ok(p.y<=350);
    assert.equal(landingY(standing,p.x,p.y,p.y+.2,9),p.y);
    assert.ok(!standing.some(t=>t.y<p.y-2 && t.y+t.h>p.y-37 && t.x<p.x+9 && t.x+t.w>p.x-9));
    for(const q of players)if(q!==p)assert.ok(Math.hypot(q.x-p.x,q.y-p.y)>=40);
  }
  const before=players.map(p=>[p.x,p.y]);
  for(let i=0;i<80;i++)advance(r,r.time+STEP*1000);
  assert.deepEqual(players.map(p=>[p.x,p.y]),before);
});

test("players cross ordinary body text that has no route ledge and land on actual room terrain",()=>{
  const r=match(), p=r.people.p0, platforms=layout(r);
  const row=map.scene.nodes.find(n=>n.kind==="text"&&n.tag==="p"&&n.w>400&&!n.tileId);
  assert.equal(row.tileId,undefined);
  const start=Math.floor(row.y)-22, past=Math.ceil(row.y+row.h)+1;
  let x,floor;
  for(x=Math.ceil(row.x)+12;x<row.x+row.w-12;x+=8){
    floor=landingY(platforms,x,start,map.scene.height,9);
    if(Number.isFinite(floor)&&floor>past)break;
  }
  assert.ok(x<row.x+row.w-12);
  Object.assign(p,{x,y:start,dy:0,ground:false});
  for(let i=0;i<160&&!p.ground;i++)tick(r,p,{});
  assert.ok(p.ground&&p.y===floor&&p.y>past&&p.lives===3);
});

test("the first K cuts the photo's top edge, then a second throw and the player can pass through the opening",()=>{
  const r=match(), p=r.people.p0;
  const [first,second]=photos.map(ledge);
  Object.assign(p,{x:first.x+20,y:first.y,ground:true,face:1});
  for(let n=0;n<42;n++)tick(r,p,{bomb:1});
  const [hole]=r.craters;
  assert.equal(r.craters.length,1);
  assert.equal(p.grenades,4);
  assert.ok(Math.abs(hole.y-first.y)<10);
  assert.equal(landingY(layout(r),hole.x,first.y,first.y+first.h,9),Infinity);
  for(const x of [first.x+10,first.x+first.w-10])assert.equal(landingY(layout(r),x,first.y,first.y+.2,9),first.y);

  let passed=false;
  for(let n=0;n<42;n++){
    tick(r,p,{bomb:2});
    if(r.bombs.some(b=>Math.abs(b.x-hole.x)<hole.r-4 && b.y>first.y+first.h+5))passed=true;
  }
  assert.ok(passed);
  assert.equal(p.grenades,3);
  assert.equal(r.craters.length,2);
  assert.ok(r.craters[1].y>first.y+first.h);
  for(let n=0;n<120;n++){
    tick(r,p,{right:p.x<hole.x-3.05});
    if(p.ground&&p.y>first.y)break;
  }
  assert.ok(p.ground&&p.y===second.y);
  assert.ok(Math.abs(p.x-hole.x)<9);
});

test("the two controls of MDN's original search form each support a player on their own printed top",()=>{
  // accessibility/assessment-finished/index.html: form.search contains an
  // input[type=search] followed by the input[type=submit] labelled Go!.
  const nodes=map.scene.nodes;
  const controls=nodes.flatMap((n,i)=>n.control==="field"||n.control==="button"
    ? [[nodes[i+1].text,n.control,n.formGroup]] : []);
  assert.deepEqual(controls,[
    ["Search query","field",1],["Go!","button",1],["Show comments","button",undefined],
    ["Enter your name","field",2],["Enter your comment","field",2],["Submit comment","button",2]
  ]);
  const field=nodes.find(n=>n.control==="field"&&n.formGroup);
  const submit=nodes.find(n=>n.control==="button"&&n.formGroup===field?.formGroup);
  assert.ok(field&&submit);
  assert.equal(nodes[nodes.indexOf(field)+1].text,"Search query");
  assert.equal(nodes[nodes.indexOf(submit)+1].text,"Go!");
  const input=ledge(field),go=ledge(submit);
  assert.ok(input&&go&&input.id!==go.id);
  assert.deepEqual([input.x,input.y+LIP_LIFT,input.w,go.x,go.y+LIP_LIFT,go.w],[714,125,232,956,125,86]);
  const r=match(),p=r.people.p0;
  const gap=(input.x+input.w+go.x)/2;
  assert.equal(landingY(layout(r),gap,input.y-1,input.y+1,1),Infinity);
  for(const t of [go,input]){
    Object.assign(p,{x:t.x+t.w/2,y:t.y-38,ground:false,dy:0});
    for(let i=0;i<60&&!p.ground;i++)tick(r,p,{});
    assert.ok(p.ground&&p.y===t.y&&p.x>t.x&&p.x<t.x+t.w);
  }
  tick(r,p,{jump:1});
  for(let i=0;i<80&&!p.ground;i++)tick(r,p,{});
  assert.ok(p.ground&&p.y===ledge(sources.find(n=>n.tag==="h1")).y&&p.lives===3);
});

test("the player can land on the visible top of the table header and the comments panel",()=>{
  const r=match(),p=r.people.p0;
  for(const [tag,y] of [["table",661],["section",2385]]){
    const node=map.scene.nodes.find(n=>n.kind==="box"&&n.tag===tag&&Math.round(n.y)===y);
    const tile=ledge(node);
    assert.ok(tile);
    assert.deepEqual([tile.x,tile.y+LIP_LIFT,tile.w],[68,y,639]);
    // Stand near the far end, away from the Show comments button and header ink.
    Object.assign(p,{x:tile.x+tile.w-30,y:y-45,ground:false,dy:0});
    for(let frame=0;frame<80&&!p.ground;frame++)tick(r,p,{});
    assert.ok(p.ground&&p.y===tile.y&&p.lives===3);
  }
});

test("a player returns through the byline and the audio-link excerpt in their respective page sections",()=>{
  const headings=text=>ledge(sources.find(n=>n.text===text));
  for(const [bottomName,topName,phrase] of [
    ["Types of bear","The trouble with Bears","By Evan Wild"],
    ["About the author","Mating rituals","text transcript"]
  ]){
    const r=match(),p=r.people.p0;
    const node=map.scene.nodes.find(n=>n.tileGlyphs&&n.text.startsWith(phrase));
    assert.ok(node);
    const [first,end]=node.tileGlyphs;
    assert.equal(node.text.slice(first?node.glyphs[(first-1)*3]:0,node.glyphs[(end-1)*3]),phrase);
    const via=ledge(node),bottom=headings(bottomName),top=headings(topName);
    if(node.x+node.w>via.x+via.w+20){
      assert.equal(landingY(layout(r),node.x+node.w-8,via.y,via.y+.2,4),Infinity);
    }
    Object.assign(p,{x:bottom.x+bottom.w/2,y:bottom.y,ground:true,jumps:2});
    let jump=0,down=0,from=bottom;
    const steer=target=>({left:p.x>target+3.05,right:p.x<target-3.05});
    for(const to of [via,top,via,bottom]){
      const aim=to.x+to.w/2;
      const takeoff=Math.max(from.x+12,Math.min(from.x+from.w-12,aim));
      for(let frame=0;frame<110&&Math.abs(p.x-takeoff)>3.05;frame++){
        tick(r,p,steer(takeoff));
        assert.ok(p.ground&&p.y===from.y);
      }
      const rise=from.y-to.y;
      if(rise<0)down++;
      for(let frame=0;frame<100;frame++){
        if(rise>0&&(frame===0||frame===18&&rise>109))jump++;
        tick(r,p,{...steer(aim),jump,down});
        if(p.ground)break;
      }
      assert.ok(p.ground&&p.y===to.y&&p.x>to.x&&p.x<to.x+to.w,from.id+" to "+to.id);
      from=to;
    }
    assert.equal(p.lives,3);
  }
});

test("the actual photograph has no intermediate printed top within a return double jump",()=>{
  const r=match(),p=r.people.p0,ground=layout(r);
  const [upper,lower]=photos.map(ledge);
  assert.equal(lower.y-upper.y,486);
  // Consider every bearing on the page, including possible routes far to either side.
  const next=standing.filter(t=>t.y>upper.y).reduce((a,b)=>a.y<b.y?a:b);
  const rise=next.y-upper.y;
  assert.ok(rise>=330);
  let lane=upper.x+16;
  while(lane<upper.x+upper.w-16&&landingY(ground,lane,upper.y+2,lower.y,9)!==lower.y)lane+=8;
  assert.ok(lane<upper.x+upper.w-16);
  Object.assign(p,{x:lane,y:upper.y,ground:true});
  tick(r,p,{down:1});
  for(let frame=0;frame<100&&!p.ground;frame++)tick(r,p,{});
  assert.ok(p.ground&&p.y===lower.y);
  let peak=p.y;
  for(let frame=0;frame<100;frame++){
    tick(r,p,{jump:frame<18?1:2});
    peak=Math.min(peak,p.y);
    if(p.ground)break;
  }
  const measuredRise=lower.y-peak;
  assert.ok(measuredRise>200&&measuredRise<rise);
  assert.ok(p.ground&&p.y===lower.y&&p.lives===3);
});

test("dropping through the last original edge costs a life at the bottom of the web page",()=>{
  const r=match(),p=r.people.p0;
  const deepest=map.tiles.reduce((lowest,t)=>t.y>lowest.y?t:lowest);
  Object.assign(p,{x:deepest.x+deepest.w/2,y:deepest.y,ground:true});
  for(let i=0;i<200&&p.lives===3;i++)tick(r,p,{down:1});
  assert.equal(p.lives,2);
  assert.ok(p.y<=350);
});
