import test from "node:test";
import assert from "node:assert/strict";
import {bannerCue,prepareArt,renderFightFrame,frameSize,bannerScale,lineRuns,FIGHT_TOTAL,SLAM,BURN_END} from "./fight-banner.mjs";
import {FIGHT_ART,FIGHT_FLAME,FIGHT_LINES,FIGHT_ART_W,FIGHT_ART_H,BANNERS} from "./fight-art.mjs";

const frame=(phase,lives)=>({phase,players:lives.map((n,i)=>({id:"p"+i,lives:n}))});
test("FIGHT! plays only when a round starts, never on entering a room",()=>{
  assert.equal(bannerCue(null,frame("lobby",[3])),null);
  assert.equal(bannerCue(null,frame("fight",[3,3])),null);
  assert.equal(bannerCue(frame("lobby",[3]),frame("countdown",[3,3])),null);
  assert.equal(bannerCue(frame("countdown",[3,3]),frame("fight",[3,3])),"fight");
  assert.equal(bannerCue(frame("fight",[3,3]),frame("fight",[3,3])),null);
  assert.equal(bannerCue(frame("result",[3,0]),frame("lobby",[3])),null);
});

test("KNOCK OFF when anyone loses a life in a fight, K.O. when the round is won",()=>{
  assert.equal(bannerCue(frame("fight",[3,3]),frame("fight",[3,2])),"knock");
  assert.equal(bannerCue(frame("fight",[2,3]),frame("fight",[1,3])),"knock");
  // the last life ends the round: K.O. only
  assert.equal(bannerCue(frame("fight",[3,1]),frame("result",[3,0])),"ko");
  assert.equal(bannerCue(frame("result",[3,0]),frame("result",[3,0])),null);
  // lives coming back for a new round, or a player leaving, is not a knock
  assert.equal(bannerCue(frame("fight",[1,2]),frame("fight",[3])),null);
  assert.equal(bannerCue(frame("lobby",[1]),frame("lobby",[3])),null);
  // a life lost in warm-up does not count
  assert.equal(bannerCue(frame("lobby",[3]),frame("lobby",[2])),null);
});

// A stand-in for the art: an orange band with a black block on it, and a black
// flame standing on the band in its own layer.
function sample(){
  const w=40,h=20,data=new Uint8ClampedArray(w*h*4),flame=new Uint8ClampedArray(w*h*4);
  for(let y=8;y<20;y++)for(let x=0;x<w;x++)data.set([255,140,20,255],(y*w+x)*4);
  for(let y=9;y<12;y++)for(let x=10;x<20;x++)data.set([10,5,5,255],(y*w+x)*4);
  for(let y=0;y<8;y++)for(let x=22;x<30;x++)flame.set([12,4,6,255],(y*w+x)*4);
  return prepareArt(w,h,data,flame);
}
const opaque=buf=>{let n=0;for(let i=3;i<buf.length;i+=4)if(buf[i])n++;return n;};

test("frames show the art, burn it away, and end on time",()=>{
  const art=sample(),{w,h}=frameSize(art),buf=new Uint8ClampedArray(w*h*4);
  assert.deepEqual([...art.band.slice(0,3)],[8,8,8]);
  assert.ok(renderFightFrame(buf,art,SLAM+500));
  const whole=opaque(buf);
  assert.ok(whole>=40*12+8*6);
  renderFightFrame(buf,art,BURN_END+500);
  assert.ok(opaque(buf)<whole);
  assert.equal(renderFightFrame(buf,art,FIGHT_TOTAL),null);
  assert.equal(opaque(buf),0);
  // every pixel is fully on or off: pixel art, no soft edges
  renderFightFrame(buf,art,900);
  for(let i=3;i<buf.length;i+=4)assert.ok(buf[i]===0||buf[i]===255);
});

test("the black flame behind the band moves from frame to frame; the band stays put",()=>{
  const art=sample(),{w,h}=frameSize(art),pick=(t,top)=>{
    const buf=new Uint8ClampedArray(w*h*4),at=renderFightFrame(buf,art,t),rows=[];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;if(buf[i+3]&&(top?y-at.oy<8:y-at.oy>=12))rows.push((x-at.ox)+","+(y-at.oy));}
    return rows.join(" ");
  };
  const flames=new Set([1100,1180,1260,1340].map(t=>pick(t,true)));
  assert.ok(flames.size>1,"the flame should change shape");
  assert.equal(pick(1100,false),pick(1340,false));
});

test("the end lines run to both edges of the screen and burn away with their ends",()=>{
  const art=sample(),lines={color:"#000",thick:3,left:{x:0,y:15,slope:-.1},right:{x:39,y:10,slope:-.1}};
  const runs=lineRuns(lines,art,{ox:14,oy:40,burned:-1},-50,120);
  const xs=runs.map(r=>r[0]);
  assert.equal(Math.min(...xs),-50);
  assert.equal(Math.max(...xs),120);
  assert.ok(runs.every(r=>r[0]<14||r[0]>14+39));
  assert.ok(lineRuns(lines,art,{ox:14,oy:40,burned:.5},-50,120).every(r=>r[0]>14));
  assert.equal(lineRuns(lines,art,{ox:14,oy:40,burned:1},-50,120).length,0);
  assert.ok(FIGHT_LINES.thick>0&&FIGHT_LINES.right.x===FIGHT_ART_W-1);
});

test("the banner slams in from twice its size and its art is a pixel image",()=>{
  assert.equal(bannerScale(0),2);
  assert.equal(bannerScale(SLAM),1);
  assert.ok(0<SLAM&&SLAM<BURN_END&&BURN_END<FIGHT_TOTAL&&FIGHT_TOTAL<=2500);
  assert.match(FIGHT_ART,/^data:image\/png;base64,/);
  assert.match(FIGHT_FLAME,/^data:image\/png;base64,/);
  assert.deepEqual(Object.keys(BANNERS),["fight","knock","ko"]);
  for(const b of Object.values(BANNERS)){assert.match(b.art,/^data:image\/png;base64,/);assert.match(b.flame,/^data:image\/png;base64,/);}
  assert.ok(FIGHT_ART_W>FIGHT_ART_H*2&&FIGHT_ART_W<=400);
});
