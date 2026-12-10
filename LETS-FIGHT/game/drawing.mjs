import {WIDTH,HEIGHT,FLIP_DURATION,BLAST_RADIUS,DAMAGE_LIMIT,GRENADE_FUSE} from "./arena.mjs";
import {normalizeSkin,SKIN_WIDTH,SKIN_HEIGHT,SKIN_INDEXES} from "./skin.mjs";
import {drawDislodgedGlyph} from "./page-debris.mjs";
import {ORIGINAL,FRAMES,GUN,GUN_AT,MUZZLE,BOLT,MUZZLE_AT,BALL,withGun} from "./hero.mjs";
import {drawBomb,drawBlast,drawHit,craterAges,drawCraterFlames,drawCraterShade} from "./bomb-art.mjs";
import {drawMiniHp,HP_CELLS} from "./hud-art.mjs";
import {RAY_GUN,BALL_GUN,GUN_LIFT,drawSword,drawRay,drawBigBall,drawRing,drawSmallBall,drawPop,drawSwing,drawDrop,drawDropArrow,
  drawGuideArrow,drawOffscreen,drawLevelUp,drawFloat,drawAmmo,drawHoldHint,drawDropNotice,drawItem,drawCutShading,drawCutFlames} from "./weapons-art.mjs";
import {cutPoints,cutBounds} from "./cut-shape.mjs";
// Outlines of the straight and fan-shaped cuts, kept between frames (the snapshots
// bring new objects each time, so they are looked up by their numbers).
const cutKey=k=>[k.kind,k.x,k.x2,k.y,k.r,k.a0,k.a1].join(",");
const outlines=new Map();
function cachedPoints(key,crater){
  let pts=outlines.get(key);
  if(!pts){pts=cutPoints(crater);outlines.set(key,pts);if(outlines.size>120)outlines.delete(outlines.keys().next().value);}
  return pts;
}
import {SWORD_BASE,SWORD_GROWTH,BEAM_LIFE,SLASH_LIFE,swingAngles} from "./arena.mjs";
import {DROP_NOTICE} from "./drops.mjs";
export {createPresentation} from "./presentation.mjs";
const ink="#191c24";
const motionPreference = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
const skinSprites=new WeakMap();
const frameWidth=SKIN_WIDTH+4;

function makeSkinFrames(skin){
  const {pixels,palette}=skin;
  let top=0,bottom=SKIN_HEIGHT;
  const emptyRow=".".repeat(SKIN_WIDTH);
  while(pixels.startsWith(emptyRow,top*SKIN_WIDTH))top++;
  while(pixels.startsWith(emptyRow,(bottom-1)*SKIN_WIDTH))bottom--;
  const legs=Math.max(1,Math.round((bottom-top)*.25));
  // Align the soles, including on images with transparent padding or a tail
  // that extends past the body. The upper silhouette is never split or cropped.
  let footLeft=SKIN_WIDTH,footRight=0;
  for(let y=Math.max(top,bottom-3);y<bottom;y++)for(let x=0;x<SKIN_WIDTH;x++){
    if(pixels[y*SKIN_WIDTH+x]!=="."){footLeft=Math.min(footLeft,x);footRight=Math.max(footRight,x);}
  }
  const footX=Math.round((footLeft+footRight+1)/2);
  const frames=[];
  for(const phase of [-1,0,1]){
    const frame=new Uint8Array(frameWidth*SKIN_HEIGHT);
    for(let y=top;y<bottom;y++)for(let x=0;x<SKIN_WIDTH;x++){
      const index=SKIN_INDEXES.indexOf(pixels[y*SKIN_WIDTH+x]);
      if(index<0)continue;
      let px=x+2,py=y;
      if(phase&&bottom-top>=8&&y>=bottom-legs&&x>=footLeft-1&&x<=footRight+1){
        const side=x<footX?-1:1;
        const step=(y-(bottom-legs)+1)/legs;
        px+=side*phase*Math.round(2*step);
        if(side===phase)py-=Math.round(2*step);
      }
      frame[py*frameWidth+px]=index+1;
    }
    const runs=palette.map(()=>[]);
    for(let y=top;y<bottom;y++)for(let x=0;x<frameWidth;){
      const start=x,index=frame[y*frameWidth+x++];
      while(x<frameWidth&&frame[y*frameWidth+x]===index)x++;
      if(index)runs[index-1].push(start,y,x-start);
    }
    frames.push(runs);
  }
  // Extend the generated hand in its own colour to meet the shared equipment.
  let palm=palette[0];
  const handRow=Math.max(top,Math.min(bottom-1,bottom-16));
  for(let x=SKIN_WIDTH-1;x>=footX;x--){
    const i=SKIN_INDEXES.indexOf(pixels[handRow*SKIN_WIDTH+x]);
    if(i>=0){palm=palette[i];break;}
  }
  return {frames,palette,palm,footX:footX+2,bottom,atlas:undefined};
}
function skinSprite(source){
  if(!source||typeof source!=="object")return null;
  if(!skinSprites.has(source)){
    const clean=normalizeSkin(source);
    skinSprites.set(source,clean?makeSkinFrames(clean):null);
  }
  return skinSprites.get(source);
}
function paintRuns(c,sprite,pose,x,y){
  for(const [color,runs] of sprite.frames[pose].entries()){
    if(!runs.length)continue;
    c.fillStyle=sprite.palette[color];
    for(let i=0;i<runs.length;i+=3)c.fillRect(x+runs[i],y+runs[i+1],runs[i+2],1);
  }
}
function skinAtlas(sprite){
  const width=frameWidth*sprite.frames.length;
  const canvas=typeof OffscreenCanvas!=="undefined"?new OffscreenCanvas(width,SKIN_HEIGHT):
    globalThis.document?.createElement("canvas");
  if(!canvas)return null;
  canvas.width=width;canvas.height=SKIN_HEIGHT;
  const c=canvas.getContext("2d");
  if(!c)return null;
  for(let i=0;i<sprite.frames.length;i++)paintRuns(c,sprite,i,frameWidth*i,0);
  return canvas;
}
function drawSkin(c,sprite,walk){
  const pose=1+Math.round(Math.sin(walk));
  if(c.drawImage&&sprite.atlas===undefined)sprite.atlas=skinAtlas(sprite);
  if(c.drawImage&&sprite.atlas){
    c.imageSmoothingEnabled=false;
    c.drawImage(sprite.atlas,pose*frameWidth,0,frameWidth,SKIN_HEIGHT,-sprite.footX,-sprite.bottom,frameWidth,SKIN_HEIGHT);
  }else paintRuns(c,sprite,pose,-sprite.footX,-sprite.bottom);
}
function pistol(box,lift=0){
  box(13,-20-lift,9,4,ink);box(13,-17-lift,4,5,ink);box(14,-19-lift,7,1,"#a9b5ad");
}
// The main character: the creator's own sprite at 2 screen pixels per sprite pixel.
// The player's colour tints only the cloak. Poses: idle, run, shoot (also the throw),
// cape (first jump and falling), ball (the double jump's spin) and crouch (knocked
// flying). Idle and run have a second frame in which the body above the legs sits
// one row lower; the cape's second frame flutters its trailing edge.
const HERO_PX=2;
const HERO_LEGS={idle:3,run:2,shoot:0,cape:0,crouch:0};
function heroFrame(rows,legs){
  const top=rows.length-legs;
  return rows.map((r,y)=>y>=top?r:y===0?".".repeat(r.length):rows[y-1]);
}
function heroRuns(rows){
  const runs=[];
  rows.forEach((r,y)=>{for(let x=0;x<r.length;){const k=r[x],start=x;while(x<r.length&&r[x]===k)x++;if(k!==".")runs.push(k,start,y,x-start);}});
  return runs;
}
// One set of frames for each thing the hero can hold: the pistol, the two dropped
// guns (laid a couple of rows higher, they are bigger), or nothing (the sword is
// drawn separately, at the hand, because its blade grows).
function heroSet(gun,lift){
  return Object.fromEntries(Object.entries(HERO_LEGS).map(([pose,legs])=>{
    const at=a=>a&&gun?{x:a.x,y:a.y-lift}:null;
    const rows=gun?withGun(FRAMES[pose],at(GUN_AT[pose]),gun):FRAMES[pose];
    const second=pose==="cape"?(gun?withGun(FRAMES.capeFlap,at(GUN_AT.capeFlap),gun):FRAMES.capeFlap):legs?heroFrame(rows,legs):rows;
    const feet=[...rows.at(-1)].flatMap((c,x)=>c==="."?[]:[x]);
    return [pose,{frames:[heroRuns(rows),heroRuns(second)],
      footX:Math.round((Math.min(...feet)+Math.max(...feet)+1)/2),height:rows.length}];
  }));
}
const HERO=heroSet(GUN,0);
const HEROES={pistol:HERO,ray:heroSet(RAY_GUN,GUN_LIFT),ball:heroSet(BALL_GUN,GUN_LIFT),sword:heroSet(null,0)};
HEROES["sword-hidden"]=HEROES.sword;
// The ball is centred on the point the double jump spins around (18 px above the feet).
HERO.ball={frames:[heroRuns(BALL),heroRuns(BALL)],footX:BALL[0].length/2,height:BALL.length/2+9};
for(const set of Object.values(HEROES))set.ball=HERO.ball;
const cloaks=new Map();
function heroPalette(color){
  if(!cloaks.has(color)){
    const hex=/^#[0-9a-f]{6}$/i.test(color||"")?color:ORIGINAL.R;
    const mix=k=>"#"+[1,3,5].map(i=>{const a=parseInt(hex.slice(i,i+2),16),b=parseInt("2a0614".slice(i-1,i+1),16);return Math.round(a+(b-a)*k).toString(16).padStart(2,"0");}).join("");
    cloaks.set(color,{...ORIGINAL,R:mix(.45),r:mix(.62)});
  }
  return cloaks.get(color);
}
function paintSprite(c,rows,pal,x0,y0){
  rows.forEach((r,y)=>{for(let x=0;x<r.length;x++)if(r[x]!=="."){c.fillStyle=pal[r[x]];c.fillRect((x0+x)*HERO_PX,(y0+y)*HERO_PX,HERO_PX,HERO_PX);}});
}
function drawHero(c,color,pose="idle",lower=0,flash=false,weapon=null,blade=0){
  const set=HEROES[weapon]||HERO,sprite=set[pose]||set.idle,pal=heroPalette(color),runs=sprite.frames[lower?1:0];
  for(let i=0;i<runs.length;i+=4){c.fillStyle=pal[runs[i]];c.fillRect((runs[i+1]-sprite.footX)*HERO_PX,(runs[i+2]-sprite.height)*HERO_PX,runs[i+3]*HERO_PX,HERO_PX);}
  // the light sword in the hand, its blade as long as it has grown
  if(weapon==="sword"&&GUN_AT[pose]&&pose!=="ball"){
    const at=GUN_AT[pose];
    drawSword(c,(at.x+3-sprite.footX)*HERO_PX,(at.y+3+(lower?1:0)-sprite.height)*HERO_PX,blade.angle??-.35,blade.length??SWORD_BASE);
  }
  if(flash&&GUN_AT[pose]&&(!weapon||weapon==="pistol")){
    const at=GUN_AT[pose];
    paintSprite(c,MUZZLE,pal,at.x+MUZZLE_AT.x-sprite.footX,at.y+MUZZLE_AT.y+(lower?1:0)-sprite.height);
  }
}
// A shot: the magenta bolt with its white glint, trailing a thin broken line.
function drawBolt(c,x,y,dir){
  c.save();c.translate(Math.round(x),Math.round(y)+1);c.scale(dir,1);
  c.fillStyle=ORIGINAL.M;c.fillRect(-28,0,12,2);c.fillRect(-34,0,2,2);c.fillRect(-40,0,2,2);
  paintSprite(c,BOLT,ORIGINAL,-7,-1);
  c.restore();
}
export function reporter(c,x,y,color,face=1,walk=0,scale=1,angle=0,skin=null,hero=null){
  drawReporter(c,x,y,color,face,walk,scale,angle,skin,false,hero);
}
function drawReporter(c,x,y,color,face,walk,scale,angle,skin,throwing,hero=null){
  c.save();c.translate(Math.round(x),Math.round(y));c.scale(scale,scale);
  if (angle) {
    c.translate(0,-18);c.rotate(angle);c.translate(0,18);
  }
  c.scale(face,1);
  const box=(x,y,w,h,t)=>{c.fillStyle=t;c.fillRect(x,y,w,h);};
  const sprite=skinSprite(skin);
  if(sprite){
    drawSkin(c,sprite,walk);
    const lift=throwing?3:0;
    box(7,-17,4,4,ink);box(9,-17-lift,6,4+lift,ink);box(10,-16-lift,4,2+lift,sprite.palm);
    pistol(box,lift);
    c.restore();
    return;
  }
  drawHero(c,color,hero?.pose,hero?.lower,hero?.flash,hero?.weapon,hero?.blade||{});
  c.restore();
}
export function night(c){
  let seed=4491;const rand=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};
  const rect=(x,y,w,h,col)=>{c.fillStyle=col;c.fillRect(x,y,w,h);};
  const grad=c.createLinearGradient(0,0,0,HEIGHT);grad.addColorStop(0,"#1d2547");grad.addColorStop(.5,"#525380");grad.addColorStop(1,"#bd8c8a");c.fillStyle=grad;c.fillRect(0,0,WIDTH,HEIGHT);
  for(let i=0;i<175;i++){const x=rand()*WIDTH,y=rand()*390,size=rand()>.9?3:1;rect(x,y,size,size,"#e7dcb7");}
  c.save();c.beginPath();c.arc(894,103,54,0,Math.PI*2);c.clip();rect(830,44,125,122,"#f2ce8f");
  for(let y=49;y<163;y+=4){const w=rand()*50;rect(835,y,w,1,"#c69f78");rect(930+rand()*7,y,18,1,"#f8e3ae");}
  for(let i=0;i<42;i++){let x=852+rand()*87,y=61+rand()*84;rect(x,y,rand()*7+1,1,"#d8b481");}c.restore();
  for(let layer=0;layer<3;layer++){
    let x=-15;while(x<WIDTH){const w=20+Math.floor(rand()*46),h=30+rand()*(100+layer*20),base=315+layer*110,y=base-h;
      const col=["#4a4c72","#353b5b","#232d46"][layer];
      rect(x,y,w,HEIGHT-y,col);rect(x+3,y-4,w-6,4,col);
      if(rand()>.54){rect(x+w*.4,y-12,9,12,col);rect(x+w*.44,y-24,2,14,col);}
      for(let a=x+4;a<x+w-4;a+=7)for(let b=y+7;b<base;b+=10)if(rand()>.72)rect(a,b,3,4,["#828096","#a38e94","#d3a27d"][layer]);
      x+=w+3;
    }
  }
  for(let i=0;i<2200;i++){rect(rand()*WIDTH,rand()*HEIGHT,2,1,"rgba(250,228,183,.055)");}
}
function launchStreak(c,x,y,dx,dy,color){
  c.save();
  c.translate(Math.round(x),Math.round(y-19));
  c.rotate(Math.atan2(dy,dx));
  c.fillStyle=ink;c.fillRect(-46,-6,25,4);c.fillRect(-35,2,20,4);c.fillRect(-24,8,10,3);
  c.fillStyle=color||"#ffdd9b";c.fillRect(-45,-5,22,2);c.fillRect(-34,3,17,2);
  c.restore();
}

// The small health bar over a damaged player: six cells, red while left.
function damageBadge(c,x,y,amount){
  const damage=Math.min(DAMAGE_LIMIT,Math.max(0,Math.round(amount||0)));
  if(!damage)return;
  drawMiniHp(c,Math.round(x),Math.round(y)+4,Math.max(0,HP_CELLS-Math.round(damage*HP_CELLS/DAMAGE_LIMIT)));
}
export function objects(c,s,elapsed=0,myId="",age=0,reducedMotion=motionPreference?.matches,view,skins){
  if(view){
    c.setTransform(1,0,0,1,-view.x,-view.y);
    c.clearRect(view.x,view.y,view.width,view.height);
  }else{c.resetTransform?.();c.clearRect(0,0,WIDTH,HEIGHT);}
  const lead=Math.min(.1,Math.max(0,age));
  const craters=s.craters||[],ages=craterAges(craters,elapsed);
  const round=craters.filter(k=>!k.kind);
  craters.forEach((crater,i)=>{
    if(crater.kind){
      // a ray's trench or a sword's fan, shaded and set alight like a bomb's crater
      const key=cutKey(crater),pts=cachedPoints(key,crater),b=cutBounds(crater);
      if(view&&(b.bottom<view.y-40||b.top>view.y+view.height+40))return;
      drawCutShading(c,pts,key);
      drawCutFlames(c,pts,ages[i],reducedMotion?0:elapsed);
      return;
    }
    if(view&&(crater.y+crater.r*1.2<view.y-20||crater.y-crater.r*1.2>view.y+view.height+20))return;
    drawCraterShade(c,crater,round);
    drawCraterFlames(c,crater,ages[i],elapsed,reducedMotion,round);
  });
  // what has dropped from the sky, each with its bouncing arrow
  for(const d of s.drops||[]){
    if(d.landed)drawDrop(c,d.x,d.y,d.kind,elapsed);
    else drawItem(c,d.kind,Math.round(d.x-12),Math.round(d.y-22));
    if(d.landed)drawDropArrow(c,d.x,d.y-44,elapsed);
  }
  // rays, balls and sword swings
  for(const b of s.beams||[]){
    const age=1-Math.max(0,b.life)/BEAM_LIFE,dir=Math.sign(b.x2-b.x)||1;
    drawRay(c,b.x,b.y,Math.abs(b.x2-b.x),dir,age,b.id%7);
  }
  for(const b of s.balls||[]){
    const x=b.x+(b.vx||0)*lead,y=b.y+(b.vy||0)*lead;
    if(!b.big){drawSmallBall(c,x,y);continue;}
    const sp=Math.hypot(b.vx,b.vy)||1;
    for(let i=1;i<=3;i++)drawRing(c,x-b.vx/sp*i*16,y-b.vy/sp*i*16,4-i,i%2?ORIGINAL.M:"#ff7cc0");
    drawBigBall(c,x,y,elapsed);
  }
  const slashing=new Set();
  for(const sl of s.slashes||[]){
    slashing.add(sl.owner);
    if(sl.spin)drawSwing(c,sl.x,sl.y,sl.a0,sl.a1,(1-Math.max(0,sl.life)/(SLASH_LIFE*1.4))/.8,sl.r-10,20);
    else drawSwing(c,sl.x,sl.y,sl.face>0?sl.a0:sl.a1,sl.face>0?sl.a1:sl.a0,(1-Math.max(0,sl.life)/SLASH_LIFE)/.8,sl.r-10);
  }
  for(const bullet of s.shots||[])drawBolt(c,bullet.x+bullet.v*lead,bullet.y,Math.sign(bullet.v)||1);
  // The grenade sprite is 16 px tall; lift it so its bottom sits on the physics shape (5 px below the centre).
  for(const b of s.bombs||[]){
    if(b.mega>=0&&b.mega!==undefined){drawItem(c,"bomb",Math.round(b.x)-8,Math.round(b.y-3)-8);continue;}
    drawBomb(c,b.x,b.y-3,GRENADE_FUSE-(Number.isFinite(b.fuse)?b.fuse:GRENADE_FUSE));
  }
  const notices=[],picks=[];
  for(const e of s.bursts||[]){
    if(e.kind==="knockout"){
      // Leave the impact direction on the page briefly, even when the body has
      // already left the camera's view. Stock and respawn are room-owned.
      if(!reducedMotion){
        const direction=Math.sign(e.dx)||1;
        c.save();c.globalAlpha=Math.min(1,e.life*2);
        launchStreak(c,e.x+direction*19,e.y,e.dx,e.dy,"#ffbd76");
        c.restore();
      }else if(!s.players?.some(p=>p.id===e.actor&&p.koTime>0)){
        damageBadge(c,e.x,e.y-57,DAMAGE_LIMIT);
      }
      continue;
    }
    if(e.kind==="glyph"){
      if(s.map?.scene&&!reducedMotion&&(!view||e.y>=view.y-80&&e.y<=view.y+view.height+80)){
        drawDislodgedGlyph(c,s.map.scene,e,Math.max(0,.28-e.life+lead));
      }
      continue;
    }
    if(e.kind==="blast"){drawBlast(c,e.x,e.y,Math.min(1,Math.max(0,e.life/.45-lead*2)),e.id||0,BLAST_RADIUS-10);continue;}
    if(e.kind==="drop"){notices.push(e);continue;}
    if(e.kind==="pickup"){picks.push(e);continue;}
    if(e.kind==="pop"){drawPop(c,e.x,e.y,1-Math.max(0,e.life)/.28);continue;}
    drawHit(c,e.x,e.y,Math.min(1,Math.max(0,e.life/.28-lead*2)),e.id||0);
  }
  if(!reducedMotion)for(const echo of s.launchEchoes||[]){
    const dir=Math.sign(echo.dx)||1;
    c.save();c.globalAlpha=echo.opacity;
    launchStreak(c,echo.x,echo.y,echo.dx,echo.dy,echo.color);
    reporter(c,echo.x,echo.y,echo.color||"#ffe0a5",dir,0,1,dir*.65,skins?.get(echo.actor));
    c.restore();
  }
  for(const p of s.players||[]){
    if(!p.lives)continue;const x=p.x+p.dx*lead,y=p.y+(p.ground?0:p.dy*lead);
    const progress=p.flipTime>0?Math.max(0,1-p.flipTime/FLIP_DURATION):0;
    const launched=p.knockout||p.koTime>0;
    const angle=launched?0.65*Math.sign(p.dx):progress*Math.PI*2*(p.flipDir||p.face);
    const flyingFast=!p.ground&&Math.abs(p.dx)>700;
    if(!reducedMotion&&(launched||flyingFast))launchStreak(c,x,y,p.dx,p.dy,p.color);
    c.globalAlpha=p.shield>0&&Math.floor(elapsed*9)%2?.72:1;
    const skin=skins?.get(p.id);
    const throwing=!!skin&&!reducedMotion&&s.bombs?.some(b=>b.owner===p.id&&b.fuse>GRENADE_FUSE-.16);
    // The pose of the default character, from what the room already shows: a bolt
    // just leaving this player's gun, a fresh bomb, the air, or running.
    const muzzle=p.x+p.face*16;
    const fired=(s.shots||[]).find(b=>b.owner===p.id&&Math.sign(b.v)===p.face&&Math.abs(b.x-muzzle)<110)||
      (s.beams||[]).some(b=>b.owner===p.id&&b.life>BEAM_LIFE-.5)||(s.balls||[]).some(b=>b.big&&b.owner===p.id&&b.life>5.7)||
      (p.weapon==="sword"&&(p.charging||p.blade>0));
    const tossed=s.bombs?.some(b=>b.owner===p.id&&b.fuse>GRENADE_FUSE-.2);
    const running=!launched&&p.ground&&Math.abs(p.dx)>1;
    const spinning=!launched&&p.flipTime>0;
    const pose=launched?"crouch":spinning?"ball":fired||tossed?"shoot":!p.ground?"cape":running?"run":"idle";
    const beat={idle:2.2,run:8,cape:6}[pose];
    // The ball turns a quarter at a time so its pixels stay crisp.
    const turn=!skin&&spinning?Math.round(angle/(Math.PI/2))*(Math.PI/2):angle;
    const weapon=slashing.has(p.id)?"swordless":p.weapon;
    const blade=p.charging?{angle:0,length:SWORD_BASE+(p.charge||0)*SWORD_GROWTH}:p.blade>0?{angle:-.2,length:p.blade}:{angle:-.6,length:SWORD_BASE};
    const hero={pose,lower:!reducedMotion&&beat?Math.floor(elapsed*beat)%2:0,flash:!!fired?.x&&Math.abs(fired.x-muzzle)<45,weapon:weapon==="swordless"?"sword-hidden":weapon,blade};
    drawReporter(c,x,y,p.color,p.face,!launched&&Math.abs(p.dx)>1?elapsed*22:0,1,reducedMotion?0:turn,skin,throwing,hero);
    c.globalAlpha=1;
    const tagY=y-(view?.y||0)<58?y+4:y-58;
    if(p.damage>0){
      const rightEdge=view?view.x+view.width:WIDTH;
      const offset=p.id===myId?(x+52>rightEdge?-34:34):0;
      damageBadge(c,x+offset,tagY,p.damage);
    }
    if(p.id===myId){
      c.fillStyle="#e7f373";c.fillRect(x-14,tagY,28,14);
      c.fillStyle=ink;c.font="bold 10px monospace";c.textAlign="center";c.fillText("YOU",x,tagY+11);
    }
    // what is left in a dropped weapon, just above the tag
    if(p.weapon&&p.ammo>0)drawAmmo(c,x,tagY-10,p.ammo,p.weapon==="sword"?3:5);
    // the first time the sword is held: press and hold J
    if(p.id===myId&&p.weapon==="sword"&&p.ammo===3&&!p.charging&&!p.blade&&!picks.some(e=>e.actor===p.id&&e.life>.2))
      drawHoldHint(c,x,tagY-14,elapsed);
    const pick=picks.find(e=>e.actor===p.id);
    if(pick){
      const age=1-Math.max(0,pick.life)/1.6;
      if(pick.item==="potion")drawFloat(c,"+3",x,tagY-16,age,"#6ee39e");
      else drawLevelUp(c,x,tagY-6,age);
    }
  }
  // the way to each drop for this player: an arrow beside them while it is on
  // screen, or a badge on the edge of the screen (with the distance) while it is not
  const me=(s.players||[]).find(p=>p.id===myId&&p.lives>0);
  if(me)for(const d of s.drops||[]){
    const box=view||{x:0,y:0,width:WIDTH,height:HEIGHT};
    const inside=d.x>box.x+10&&d.x<box.x+box.width-10&&d.y>box.y+20&&d.y<box.y+box.height-10;
    const angle=Math.atan2(d.y-20-(me.y-20),d.x-me.x);
    if(inside){if(Math.hypot(d.x-me.x,d.y-me.y)>60)drawGuideArrow(c,me.x,me.y-24,angle,elapsed);continue;}
    const cx=box.x+box.width/2,cy=box.y+box.height/2,dx=d.x-cx,dy=d.y-cy;
    const k=Math.min((box.width/2-40)/Math.max(1,Math.abs(dx)),(box.height/2-46)/Math.max(1,Math.abs(dy)));
    drawOffscreen(c,cx+dx*k,cy+dy*k,Math.atan2(dy,dx),d.kind,Math.max(1,Math.round(Math.hypot(d.x-me.x,d.y-me.y)/40)),elapsed);
  }
  // the full-width notice when something drops
  const notice=notices.at(-1);
  if(notice){
    const box=view||{x:0,y:0,width:WIDTH,height:HEIGHT};
    c.save();c.translate(box.x,box.y);
    drawDropNotice(c,box.width,box.height,notice.item,1-Math.max(0,notice.life)/DROP_NOTICE,box.width<700?2:3);
    c.restore();
  }
}
