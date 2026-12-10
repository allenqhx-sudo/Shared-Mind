// Feet-centre travel from the fixed-step player simulation. At the top of
// the double jump only nearly vertical returns are accepted: a lateral miss
// there costs substantially more than the same miss lower in the arc.
const single=[[0,268.4],[20,250.1],[40,231.8],[60,213.5],[80,189.1],[90,176.9],
  [100,158.6],[104,146.4],[107,134.2],[109,122],[109.575,115.9]];
const double=[[0,354],[80,317],[130,293],[165,274],[195,240],[202,145],[208,64]];
export const maxRise=double.at(-1)[0];
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const pad=t=>Math.min(12,t.w/2);
export const gap=(a,b)=>Math.max(0,a.x-b.x-b.w,b.x-a.x-a.w);
function travel(curve,rise){
  if(rise>curve.at(-1)[0])return -Infinity;
  for(let i=1;i<curve.length;i++){
    const [y1,d1]=curve[i];
    if(rise<=y1){
      const [y0,d0]=curve[i-1];
      return d0+(d1-d0)*(rise-y0)/(y1-y0);
    }
  }
}
export function easy(a,b){return gap(a,b)<=travel(single,Math.abs(a.y-b.y))+18+6.1;}
const doubleTravel=rise=>travel(double,rise)-8;
export function reliable(a,b){
  return gap(a,b)+pad(a)+pad(b)<=doubleTravel(Math.abs(a.y-b.y));
}

// Text relays use frozen Range measurements. Their ownership is expressed in
// grapheme indices, not UTF-16 indices, screen fractions or inferred advances.
export function glyphLanding(node, range, width, height){
  if(node.kind!=="text"||!Array.isArray(node.glyphs)||!Array.isArray(range)||range.length!==2)return;
  const [first,end]=range,g=node.glyphs;
  if(!Number.isInteger(first)||!Number.isInteger(end)||first<0||end<=first||end*3>g.length)return;
  const [t,r,b,l]=node.clip||[0,0,0,0];
  let left=Infinity,right=-Infinity;
  const ink=[];
  for(let k=first*3;k<end*3;k+=3){
    left=Math.min(left,g[k+1]);right=Math.max(right,g[k+2]);
    if(!/^\s+$/u.test(node.text.slice(k?g[k-3]:0,g[k])))ink.push(k);
  }
  if(!ink.length)return;
  // Tabs, large spacing and discontiguous bidi runs do not become a floor
  // across the unprinted portion of a line.
  ink.sort((a,b)=>g[a+1]-g[b+1]);
  const space=Math.max(10,Math.min(20,node.h*.8));
  let last=g[ink[0]+2];
  for(const k of ink){
    if(g[k+1]-last>space)return;
    last=Math.max(last,g[k+2]);
  }
  // Reject a visually disjoint bidi selection that encloses other logical
  // characters. Neighbouring DOM Range edges can overlap by a tenth of a px.
  for(let k=0;k<g.length;k+=3){
    if(k>=first*3&&k<end*3)continue;
    if(Math.min(right,g[k+2])-Math.max(left,g[k+1])>.65)return;
  }
  if(left<l-.15||right>node.w-r+.15||node.x+left<-.15||node.x+right>width+.15)return;
  const x=clamp(Math.round(node.x+Math.max(l,left)),0,width);
  const stop=clamp(Math.round(node.x+Math.min(node.w-r,right)),0,width);
  const y=Math.max(0,Math.round(node.y+t));
  const h=Math.min(24,height-y,Math.round(node.y+node.h-b)-y);
  if(stop<=x||h<6)return;
  return {x,y,w:stop-x,h};
}

const wordLike=/[\p{L}\p{N}\p{Extended_Pictographic}]/u;
const ideograph=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Extended_Pictographic}]/u;
const separator=/^\s+$/u;
const semantic=new Set(["a","label","figcaption","caption","th","dt","legend","small","button","h4","h5","h6"]);

// A long Latin word is never cut to suit a jump. Scripts without spaces are
// sampled at the browser's measured grapheme boundaries.
function words(node){
  const result=[],g=node.glyphs;
  let start=-1;
  function close(end){
    if(start<0)return;
    if(wordLike.test(node.text.slice(start?g[start*3-3]:0,g[end*3-3])))result.push([start,end]);
    start=-1;
  }
  for(let i=0;i<g.length/3;i++){
    const c=node.text.slice(i?g[i*3-3]:0,g[i*3]);
    if(separator.test(c)){close(i);continue;}
    if(ideograph.test(c)){close(i);result.push([i,i+1]);}
    else if(start<0)start=i;
  }
  close(g.length/3);
  return result;
}

function lineCandidates(node,index,scene,width,visible){
  if(!Array.isArray(node.glyphs)||!node.text||node.w<22||node.h<6)return [];
  const units=words(node);
  if(!units.length)return [];
  // Limit alternatives before testing visibility. Preserve both ends and the
  // middle of wide lines so adjacent paragraphs can meet on a diagonal.
  const samples=new Set();
  const stride=Math.max(1,Math.ceil((units.length-1)/8));
  for(let i=0;i<units.length;i+=stride)samples.add(i);
  samples.add(units.length-1);
  const alternatives=[];
  for(const i of samples){
    const first=units[i][0];
    let chosen;
    for(let j=i;j<Math.min(i+10,units.length);j++){
      const end=units[j][1];
      if(end-first>28)break;
      const geometry=glyphLanding(node,[first,end],width,scene.height);
      if(!geometry)continue;
      if(geometry.w>130)break;
      if(geometry.w<22)continue;
      if(!visible(index,node,geometry))continue;
      chosen={...geometry,index,range:[first,end],priority:semantic.has(node.tag)?0:1};
      if(geometry.w>=68||j-i>=2&&!ideograph.test(node.text.slice(first?node.glyphs[first*3-3]:0,node.glyphs[end*3-3])))break;
    }
    if(!chosen)continue;
    alternatives.push(chosen);
  }
  const middle=c=>c.x+c.w/2;
  alternatives.sort((a,b)=>middle(a)-middle(b));
  if(alternatives.length<=3)return alternatives;
  const first=alternatives[0],last=alternatives.at(-1);
  const halfway=(middle(first)+middle(last))/2;
  const centre=alternatives.slice(1,-1).reduce((a,b)=>
    Math.abs(middle(a)-halfway)<=Math.abs(middle(b)-halfway)?a:b);
  return [first,centre,last];
}

export function byHeight(){
  const rows=new Map();
  return {
    add(t){
      const i=Math.floor(t.y/96);
      if(!rows.has(i))rows.set(i,[]);
      rows.get(i).push(t);
    },
    *near(t,distance){
      for(let i=Math.floor((t.y-distance)/96);i<=Math.floor((t.y+distance)/96);i++){
        for(const edge of rows.get(i)||[])if(Math.abs(edge.y-t.y)<=distance)yield edge;
      }
    }
  };
}

function parent(node){
  while(node.root!==node){node.root=node.root.root;node=node.root;}
  return node;
}
function unite(a,b){
  const x=parent(a),y=parent(b);
  if(x===y)return false;
  y.root=x;
  return true;
}

// Search outward from every real landing at once. The fronts meet on paths
// made entirely of measured source ranges. Paying one hop per optional range
// keeps direct native detours free, and does not fill an impassable gap.
export function sourceRelays(native,scene,width,visible,unusedBoxes,occupied,limit){
  const primary=native.map(t=>({...t,anchor:true}));
  const top=primary.reduce((v,t)=>Math.min(v,t.y),Infinity);
  const bottom=primary.reduce((v,t)=>Math.max(v,t.y),-Infinity);
  // Once the real landings connect, text inside their vertical extent cannot
  // create a necessary link. Avoid segmenting dense, already playable pages.
  const outside=y=>y<top-300||y>bottom+300;
  if(primary.length&&!scene.nodes.some(n=>n.kind==="text"&&n.glyphs&&outside(n.y))&&
     !unusedBoxes.some(c=>outside(c.y))){
    const index=byHeight();
    for(const a of primary){
      a.root=a;
      for(const b of index.near(a,maxRise))if(reliable(a,b))unite(a,b);
      index.add(a);
    }
    if(primary.every(a=>parent(a)===parent(primary[0])))return [];
  }
  const cells=new Map();
  function offer(c){
    // Control candidate density before graph search. All retained geometry
    // comes from its owner, including in heavily overprinted documents.
    const key=Math.floor((c.x+c.w/2)/48)+","+Math.floor(c.y/24);
    const prev=cells.get(key);
    if(!prev||c.priority<prev.priority||c.priority===prev.priority&&c.w>prev.w)cells.set(key,c);
  }
  for(const c of unusedBoxes){
    const index=c.owners[0];
    // A thinned heading can be offered again below with its measured glyph range.
    if(scene.nodes[index].kind==="text")continue;
    if(c.w>=22&&!occupied.has(index))offer({x:c.x,y:c.y,w:c.w,h:c.h,index,priority:0});
  }
  for(const [i,n] of scene.nodes.entries()){
    if(n.kind!=="text"||occupied.has(i))continue;
    for(const c of lineCandidates(n,i,scene,width,visible))offer(c);
  }
  const options=[...cells.values()].sort((a,b)=>a.priority-b.priority||a.y-b.y||a.x-b.x||a.index-b.index);
  const selected=new Set();
  // A text-only page needs real entry/exit points. On a mostly textual
  // page, support a substantial text section beyond its first or last card.
  const byY=[...options].sort((a,b)=>a.y-b.y||a.priority-b.priority||a.x-b.x);
  const first=byY[0],last=byY.at(-1);
  if(first){
    const seed=c=>{if(!selected.has(c)){c.anchor=true;selected.add(c);}};
    if(first.y<top-300)seed(first);
    if(last.y>bottom+300&&(!selected.size||first.index!==last.index&&!reliable(first,last)))seed(last);
  }
  const locked=new Map([...selected].map(c=>[c.index,c]));
  // If competing branches initially prefer different pieces of one line,
  // pin the committed piece and search the remaining branches again.
  for(let pass=0;pass<2;pass++){
    const choices=options.filter(c=>!locked.has(c.index)||locked.get(c.index)===c);
    if(!connectRanges(primary,choices,selected,locked))break;
  }
  if(native.length+selected.size>limit)throw Error("This page has more than "+limit+" platforms. Choose a shorter page.");
  return [...selected].sort((a,b)=>a.index-b.index);
}

function compatiblePath(a,b,locked){
  const path=new Map();
  for(const start of [a,b])for(let t=start;!t.anchor;t=t.previous){
    const other=locked.get(t.index)||path.get(t.index);
    if(other&&other!==t)return;
    path.set(t.index,t);
  }
  return path;
}

function connectRanges(primary,options,selected,locked){
  const places=byHeight(),front=[];
  for(const c of primary.concat(options)){
    c.anchor=c.anchor||selected.has(c);
    c.origin=undefined;
    if(!c.anchor)continue;
    c.root=c;c.depth=0;c.preference=0;
    for(const other of places.near(c,maxRise))if(reliable(c,other))unite(c,other);
    places.add(c);
    front.push(c);
  }
  const groups=new Set(front.map(parent));
  if(groups.size<=1)return false;
  for(const c of options)if(!c.anchor)places.add(c);
  const bridges=new Map();
  for(const [i,group] of [...groups].entries())group.group=i;
  for(const anchor of front)anchor.origin=parent(anchor);
  for(let head=0;head<front.length;head++){
    const a=front[head];
    for(const b of places.near(a,maxRise)){
      if(a===b||a.index!==undefined&&a.index===b.index||!reliable(a,b))continue;
      if(!b.origin){
        b.origin=a.origin;b.depth=a.depth+1;b.previous=a;
        b.preference=a.preference+b.priority;
        front.push(b);
      }else if(a.origin!==b.origin){
        const lo=Math.min(a.origin.group,b.origin.group),hi=Math.max(a.origin.group,b.origin.group);
        const key=lo*groups.size+hi,depth=a.depth+b.depth,pref=a.preference+b.preference;
        const best=bridges.get(key);
        if((!best||depth<best.depth||depth===best.depth&&pref<best.pref)&&compatiblePath(a,b,locked)){
          bridges.set(key,{a,b,depth,pref});
        }
      }
    }
  }
  let conflict=false;
  for(const {a,b} of [...bridges.values()].sort((x,y)=>x.depth-y.depth||x.pref-y.pref)){
    if(parent(a.origin)===parent(b.origin))continue;
    const path=compatiblePath(a,b,locked);
    if(!path){conflict=true;continue;}
    unite(a.origin,b.origin);
    for(const [index,t] of path){selected.add(t);locked.set(index,t);}
  }
  return conflict;
}
