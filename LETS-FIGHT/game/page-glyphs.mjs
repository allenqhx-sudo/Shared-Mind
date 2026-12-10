// A run contains at most 320 UTF-16 units. The low nine bits therefore fit
// every logical grapheme index; the rest is the stable frozen paint index.
const STRIDE=512;
export function encodeGlyph(nodeIndex,glyphIndex){return nodeIndex*STRIDE+glyphIndex;}
export function decodeGlyph(id){
  return Number.isSafeInteger(id)&&id>=0?{nodeIndex:Math.floor(id/STRIDE),glyphIndex:id%STRIDE}:null;
}
export function glyphAtId(scene,id){
  const ref=decodeGlyph(id);
  if(!ref||scene?.version!==2)return null;
  const {nodeIndex,glyphIndex}=ref;
  const node=scene.nodes?.[nodeIndex];
  if(node?.kind!=="text"||!Array.isArray(node.glyphs))return null;
  const g=node.glyphs,i=glyphIndex*3;
  if(i+2>=g.length)return null;
  const start=i?g[i-3]:0,end=g[i],left=g[i+1],right=g[i+2];
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<=start||end>node.text.length||
    !Number.isFinite(left)||!Number.isFinite(right)||right<=left)return null;
  return {id,nodeIndex,glyphIndex,node,start,end,text:node.text.slice(start,end),
    x:node.x+left,y:node.y,w:right-left,h:node.h};
}

const ownersByScene=new WeakMap();
function tileOwners(scene){
  let owners=ownersByScene.get(scene);
  if(!owners){
    owners=new Map();
    for(const [index,node] of scene.nodes.entries()){
      if(!node.tileId)continue;
      if(!owners.has(node.tileId))owners.set(node.tileId,[]);
      owners.get(node.tileId).push(index);
    }
    ownersByScene.set(scene,owners);
  }
  return owners;
}

function merged(intervals){
  const result=[];
  for(const [left,right] of intervals.sort((a,b)=>a[0]-b[0])){
    if(right<=left)continue;
    const last=result.at(-1);
    if(last&&left<=last[1])last[1]=Math.max(last[1],right);
    else result.push([left,right]);
  }
  return result;
}

function uncoveredBy(wanted,retained){
  const result=[];
  let j=0;
  for(const [a,b] of wanted){
    let start=a;
    while(j<retained.length&&retained[j][1]<=a)j++;
    for(let k=j;k<retained.length&&retained[k][0]<b;k++){
      const [left,right]=retained[k];
      if(start<left)result.push([start,Math.min(left,b)]);
      start=Math.max(start,right);
      if(start>=b)break;
    }
    if(start<b)result.push([start,b]);
  }
  return result;
}

function commonTo(a,b){
  const result=[];
  let i=0,j=0;
  while(i<a.length&&j<b.length){
    const left=Math.max(a[i][0],b[j][0]),right=Math.min(a[i][1],b[j][1]);
    if(left<right)result.push([left,right]);
    if(a[i][1]<b[j][1])i++;
    else j++;
  }
  return result;
}

// Whole-run platforms in older maps already have a shared damage model,
// including their measured spaces. Keep their collision identical on rejoin.
function wholeRunIntervals(node,missing){
  const removed=[],retained=[];
  for(let k=0;k<node.glyphs.length;k+=3){
    const group=missing.has(k/3)?removed:retained;
    group.push([node.x+node.glyphs[k+1],node.x+node.glyphs[k+2]]);
  }
  return uncoveredBy(merged(removed),merged(retained));
}

// A tile can use just one measured phrase from a much longer run. Keep
// logical grapheme IDs for damage, then combine widths in visual (x) order.
function relayIntervals(node,missing){
  const glyphs=node.glyphs,selection=node.tileGlyphs;
  if(!Array.isArray(selection)||selection.length!==2)return [];
  const [first,end]=selection;
  if(!Number.isInteger(first)||!Number.isInteger(end)||first<0||end<=first||end*3>glyphs.length)return [];
  const clipLeft=node.x+(node.clip?.[3]??0);
  const clipRight=node.x+node.w-(node.clip?.[1]??0);
  const removed=[],ink=[];
  let firstX=Infinity,lastX=-Infinity;
  for(let i=first;i<end;i++){
    const k=i*3;
    const left=Math.max(clipLeft,node.x+glyphs[k+1]);
    const right=Math.min(clipRight,node.x+glyphs[k+2]);
    if(right<=left)continue;
    firstX=Math.min(firstX,left);lastX=Math.max(lastX,right);
    if(missing.has(i))removed.push([left,right]);
    else if(node.text.slice(k?glyphs[k-3]:0,glyphs[k]).trim())ink.push([left,right]);
  }
  if(!removed.length)return [];
  const retained=merged(ink);
  // Caret intervals may overlap for ligatures or combining scripts. A
  // surviving outline still carries weight anywhere its interval overlaps.
  const cuts=uncoveredBy(merged(removed),retained);
  if(!cuts.length)return [];

  // The collision tile rounds its outer boundaries, unlike interior glyphs.
  // Cover that rounding fringe too when the first or last letter disappears.
  const leftEdge=Math.floor(firstX),rightEdge=Math.ceil(lastX);
  const spans=[];
  let cut=0;
  for(const [a,b] of retained){
    const left=a<=firstX+1e-7?leftEdge:a;
    const right=b>=lastX-1e-7?rightEdge:b;
    const prev=spans.at(-1);
    if(prev){
      while(cut<cuts.length&&cuts[cut][1]<=prev[1])cut++;
      // Only keep inter-word spacing between two surviving ink intervals;
      // isolated spaces next to a torn edge cannot hold a player or a frame.
      if(cut===cuts.length||cuts[cut][0]>=left){
        prev[1]=right;
        continue;
      }
    }
    spans.push([left,right]);
  }
  return uncoveredBy([[leftEdge,rightEdge]],spans);
}

// Coincident surfaces may share a single tile. Only the part erased in every
// owner can lose support. A painted image/box behind the letters stays solid.
export function erasedIntervals(scene,marks){
  const byNode=new Map(),byTile=new Map();
  if(!marks.length||scene?.version!==2||!scene.nodes)return byTile;
  for(const id of marks){
    const hit=glyphAtId(scene,id);
    if(!hit?.node.tileId)continue;
    if(!byNode.has(hit.nodeIndex))byNode.set(hit.nodeIndex,new Set());
    byNode.get(hit.nodeIndex).add(hit.glyphIndex);
  }
  const owners=tileOwners(scene),touched=new Set();
  for(const index of byNode.keys())touched.add(scene.nodes[index].tileId);
  for(const tileId of touched){
    const coOwners=owners.get(tileId);
    if(coOwners.some(j=>!byNode.has(j)))continue;
    let common;
    for(const index of coOwners){
      const node=scene.nodes[index],missing=byNode.get(index);
      const ranges=node.relay&&node.tileGlyphs?relayIntervals(node,missing):wholeRunIntervals(node,missing);
      common=common?commonTo(common,ranges):ranges;
      if(!common.length)break;
    }
    if(common?.length)byTile.set(tileId,common);
  }
  return byTile;
}
