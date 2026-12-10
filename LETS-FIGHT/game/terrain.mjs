import {erasedIntervals} from "./page-glyphs.mjs";
import {cutSpan,touches} from "./cut-shape.mjs";
// The visual mask is circular. Collision cuts each one-pixel-wide game-world
// column by analytic chords, retaining all solid intervals, including cave roofs.
export function intersects(tile,circle){
  const x=Math.max(tile.x,Math.min(tile.x+tile.w,circle.x));
  const y=Math.max(tile.y,Math.min(tile.y+tile.h,circle.y));
  return (x-circle.x)**2+(y-circle.y)**2<circle.r**2;
}

function cutColumn(tile,circles,x){
  const cuts=[];
  for(const c of circles){
    // bomb craters, ray trenches and sword fans (game/cut-shape.mjs)
    const span=cutSpan(c,x);
    if(!span)continue;
    const top=Math.max(tile.y,span[0]),bottom=Math.min(tile.y+tile.h,span[1]);
    if(top<bottom)cuts.push([top,bottom]);
  }
  cuts.sort((a,b)=>a[0]-b[0]);
  const solid=[];
  let start=tile.y;
  for(const [top,bottom] of cuts){
    if(start<top)solid.push(start,top);
    start=Math.max(start,bottom);
  }
  if(start<tile.y+tile.h)solid.push(start,tile.y+tile.h);
  return solid;
}

const mapCache=new WeakMap();
const empty=[];
const localCache=new WeakMap();
const materialCache=new WeakMap();

// Return the same array if the cut falls entirely inside a previous hole.
function subtractInterval(spans, top, bottom) {
  if (!(top < bottom)) return spans;
  let result;
  for (let index = 0; index < spans.length; index += 2) {
    const start = spans[index];
    const end = spans[index + 1];
    if (start >= bottom || end <= top) {
      if (result) result.push(start, end);
      else if (start >= bottom) break;
      continue;
    }
    if (!result) result = spans.slice(0, index);
    if (start < top) result.push(start, top);
    if (bottom < end) result.push(bottom, end);
  }
  return result ?? spans;
}

function cutTile(tile, cuts, from) {
  let columns = tile.columns;
  let ownsColumns = false;
  for (let index = from; index < cuts.length; index++) {
    const cut = cuts[index];
    if (!touches(tile, cut)) continue;
    // The full rebuild gives every intersected tile columns, including grazing
    // hits between pixel centres. Share only a frozen initial full-height span.
    if (!columns) {
      const solid = tile.h > 0 ? Object.freeze([tile.y, tile.y + tile.h]) : Object.freeze([]);
      columns = new Array(Math.ceil(tile.w)).fill(solid);
      ownsColumns = true;
    }
    // A fan's visual outline is jagged. Its physics still samples a true radius.
    const line = cut.kind === "line";
    const left = line ? Math.min(cut.x, cut.x2) : cut.x - cut.r;
    const right = line ? Math.max(cut.x, cut.x2) : cut.x + cut.r;
    const first = Math.max(0, Math.floor(left - tile.x));
    const last = Math.min(columns.length - 1, Math.floor(right - tile.x));
    for (let col = first; col <= last; col++) {
      const sampleX = tile.x + col + Math.min(1, tile.w - col) * 0.5;
      const interval = cutSpan(cut, sampleX);
      if (!interval) continue;
      const updated = subtractInterval(columns[col], interval[0], interval[1]);
      if (updated === columns[col]) continue;
      if (!ownsColumns) {
        columns = columns.slice();
        ownsColumns = true;
      }
      columns[col] = updated;
    }
  }
  if (!ownsColumns) return tile;
  if (!tile.columns && tile.textSpans) {
    const { textSpans, ...base } = tile;
    return { ...base, columns, textSpans };
  }
  return { ...tile, columns };
}

function appendCuts(tiles, cuts, from) {
  let result = tiles;
  for (let index = 0; index < tiles.length; index++) {
    const updated = cutTile(tiles[index], cuts, from);
    if (updated === tiles[index]) continue;
    if (result === tiles) result = tiles.slice();
    result[index] = updated;
  }
  return result;
}

function rebuildTerrain(tileList, broken, craters, marks, scene, previous) {
  const missingText=erasedIntervals(scene,marks);
  const tiles=tileList.filter(t=>!broken.includes(t.id)).map(tile=>{
    const holes=craters.filter(c=>touches(tile,c));
    const missing=missingText.get(tile.id);
    if(!holes.length&&!missing)return tile;
    const damageKey=JSON.stringify([holes,missing]);
    const cached=materialCache.get(tile);
    if(cached?.key===damageKey)return cached.damaged;
    const damaged={...tile};
    if(holes.length){
      damaged.columns=Array.from({length:Math.ceil(tile.w)},(_,i)=>cutColumn(tile,holes,tile.x+i+Math.min(1,tile.w-i)*.5));
    }
    if(missing){
      damaged.textSpans=[];
      let start=tile.x;
      const end=tile.x+tile.w;
      for(const [left,right] of missing){
        if(left>start&&start<end)damaged.textSpans.push(start,Math.min(left,end));
        start=Math.max(start,right);
      }
      if(start<end)damaged.textSpans.push(start,end);
    }
    materialCache.set(tile,{key:damageKey,damaged});
    return damaged;
  });
  // A crater in prose or in the middle of a tall image often changes only
  // the painted page. Keep the indexed collision list when every edge agrees.
  return previous.length===tiles.length&&tiles.every((tile,i)=>tile===previous[i]) ? previous : tiles;
}

export function terrainLayout(tileList,state){
  const broken=state.broken||empty,craters=state.craters||empty;
  const marks=state.damagedGlyphs||empty,scene=marks.length?state.map?.scene:null;
  if(!broken.length&&!craters.length&&!marks.length)return tileList;
  const entry=localCache.get(state);
  if(entry&&entry.scene===scene&&entry.marks===marks&&entry.markCount===marks.length&&entry.tileList===tileList&&entry.cuts===craters&&entry.count===craters.length&&entry.broken===broken&&entry.missing===broken.length)return entry.tiles;
  const key=JSON.stringify([broken,craters,marks]);
  let geometry=mapCache.get(tileList);
  if(!geometry||geometry.key!==key||geometry.scene!==scene){
    // Only append to the material from an identical history. Network snapshots
    // may contain new arrays, or replace old cuts while increasing the count.
    let tiles;
    if (!geometry && craters.length === 1 && !broken.length && !marks.length) {
      tiles = appendCuts(tileList, craters, 0);
    } else if (geometry && geometry.scene === scene && geometry.cutCount < craters.length &&
               geometry.key === JSON.stringify([broken, craters.slice(0, geometry.cutCount), marks])) {
      tiles = appendCuts(geometry.tiles, craters, geometry.cutCount);
    } else {
      tiles = rebuildTerrain(tileList, broken, craters, marks, scene, geometry?.tiles ?? tileList);
    }
    geometry = { key, tiles, scene, cutCount: craters.length };
    mapCache.set(tileList,geometry);
  }
  localCache.set(state,{tileList,scene,marks,markCount:marks.length,count:craters.length,cuts:craters,broken,missing:broken.length,tiles:geometry.tiles});
  return geometry.tiles;
}

// The room, predictor and remote animation all ask for the same small vertical
// sweep at each tick. Cache the cold geometry once, independent of any camera.
const BAND_HEIGHT=192;
const surfaceBands=new WeakMap();
export function nearbySurfaces(tiles,top,bottom){
  if(tiles.length<32||!Number.isFinite(top)||!Number.isFinite(bottom))return tiles;
  const first=Math.floor(top/BAND_HEIGHT),last=Math.floor(bottom/BAND_HEIGHT);
  if(last-first>2||last<first)return tiles;
  let bands=surfaceBands.get(tiles);
  if(!bands){
    bands=new Map();
    for(const tile of tiles){
      const end=Math.floor((tile.y+tile.h)/BAND_HEIGHT);
      for(let i=Math.floor(tile.y/BAND_HEIGHT);i<=end;i++){
        if(!bands.has(i))bands.set(i,[]);
        bands.get(i).push(tile);
      }
    }
    surfaceBands.set(tiles,bands);
  }
  if(first===last)return bands.get(first)||empty;
  // A tall rectangle may appear twice at the boundary. The earliest-floor
  // query is idempotent, so it need not allocate a Set on physics ticks.
  const result=[];
  for(let i=first;i<=last;i++)if(bands.has(i))result.push(...bands.get(i));
  return result;
}

// Clip the footprint against the exact surviving grapheme intervals before
// sampling circular craters. A narrow letter cannot drop a wider foot that
// still overlaps either neighbour, even at fractional CSS coordinates.
function floorAcross(tile,left,right,oldY,newY,follow,hit){
  if(right<=left)return hit;
  if(!tile.columns)return follow||oldY<=tile.y+.2?Math.min(tile.y,hit):hit;
  const first=Math.max(0,Math.floor(left-tile.x));
  const last=Math.min(tile.columns.length-1,Math.ceil(right-tile.x)-1);
  for(let i=first;i<=last;i++){
    const spans=tile.columns[i];
    for(let j=0;j<spans.length;j+=2){
      const top=spans[j],bottom=spans[j+1];
      if(top>newY||top>=hit)break;
      if(bottom>oldY-.2&&(follow||top>=oldY-.2)){hit=top;break;}
    }
  }
  return hit;
}

// Select the earliest reachable upper boundary across the foot's horizontal span.
export function landingY(platforms,x,oldY,newY,half,follow=false){
  let hit=Infinity;
  for(const tile of nearbySurfaces(platforms,oldY-.2,newY)){
    if(x+half<=tile.x||x-half>=tile.x+tile.w||tile.y>newY||tile.y>=hit||tile.y+tile.h<=oldY-.2)continue;
    const left=Math.max(x-half,tile.x),right=Math.min(x+half,tile.x+tile.w);
    if(!tile.textSpans){
      hit=floorAcross(tile,left,right,oldY,newY,follow,hit);
      continue;
    }
    for(let i=0;i<tile.textSpans.length;i+=2){
      if(tile.textSpans[i]>=right)break;
      hit=floorAcross(tile,Math.max(left,tile.textSpans[i]),Math.min(right,tile.textSpans[i+1]),oldY,newY,follow,hit);
    }
  }
  return hit;
}

// Sweep the grenade hitbox along one physics step. A slab test finds the
// contact time even when both endpoints lie beyond a thin piece of material.
export function sweepRectangle(x,y,dx,dy,halfW,halfH,left,top,right,bottom){
  let enter=0,leave=1;
  if(dx===0){
    if(x<left-halfW||x>right+halfW)return null;
  }else{
    const a=(left-halfW-x)/dx,b=(right+halfW-x)/dx;
    enter=Math.max(enter,Math.min(a,b));leave=Math.min(leave,Math.max(a,b));
  }
  if(dy===0){
    if(y<top-halfH||y>bottom+halfH)return null;
  }else{
    const a=(top-halfH-y)/dy,b=(bottom+halfH-y)/dy;
    enter=Math.max(enter,Math.min(a,b));leave=Math.min(leave,Math.max(a,b));
  }
  if(enter>leave)return null;
  // The visible crater is centred on the actual material, not on the
  // grenade's centre a hitbox radius short of the wall.
  return {contactFraction:enter,x:Math.max(left,Math.min(right,x+dx*enter)),
    y:Math.max(top,Math.min(bottom,y+dy*enter))};
}

export function sweepTerrain(platforms,x,y,dx,dy,halfW,halfH){
  const minX=Math.min(x,x+dx)-halfW,maxX=Math.max(x,x+dx)+halfW;
  const minY=Math.min(y,y+dy)-halfH,maxY=Math.max(y,y+dy)+halfH;
  let first=null;
  function test(left,top,right,bottom){
    if(left>=right||bottom<minY||top>maxY)return;
    const hit=sweepRectangle(x,y,dx,dy,halfW,halfH,left,top,right,bottom);
    if(hit&&(!first||hit.contactFraction<first.contactFraction))first=hit;
  }
  for(const tile of nearbySurfaces(platforms,minY,maxY)){
    if(tile.x>maxX||tile.x+tile.w<minX||tile.y>maxY||tile.y+tile.h<minY)continue;
    const material=(left,right)=>{
      if(right<minX||left>maxX)return;
      if(!tile.columns){test(left,tile.y,right,tile.y+tile.h);return;}
      // Inspect just the swept horizontal window of the cached crater columns.
      const start=Math.max(0,Math.ceil(Math.max(left,minX)-tile.x)-1);
      const end=Math.min(tile.columns.length-1,Math.floor(Math.min(right,maxX)-tile.x));
      for(let col=start;col<=end;col++){
        const l=Math.max(tile.x+col,left),r=Math.min(tile.x+col+1,right);
        const spans=tile.columns[col];
        for(let i=0;i<spans.length;i+=2)test(l,spans[i],r,spans[i+1]);
      }
    };
    if(!tile.textSpans)material(tile.x,tile.x+tile.w);
    else for(let i=0;i<tile.textSpans.length;i+=2)material(tile.textSpans[i],tile.textSpans[i+1]);
    if(first?.contactFraction===0)break;
  }
  return first;
}
