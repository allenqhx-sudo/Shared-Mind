import {byHeight,easy,gap,maxRise,reliable,sourceRelays} from "./page-bridges.mjs";
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const overlaps=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x));
const webId=id=>/^web-[1-9]\d*$/.test(id);
const rgb=color=>/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(color||"")?parseInt(color.slice(1,7),16):-1;
const alpha=color=>color?.length===9?parseInt(color.slice(7),16)/255:1;
function composite(ink,under,a){
  if(a===1||under<0)return ink;
  let result=0;
  for(const shift of [0,8,16])result|=Math.round(((ink>>shift)&255)*a+((under>>shift)&255)*(1-a))<<shift;
  return result;
}
function contrast(a,b){
  if(a<0||b<0)return a!==b;
  return [0,8,16].some(s=>Math.abs(((a>>s)&255)-((b>>s)&255))>=8);
}
function bounds(n,width,height){
  const [t,r,b,l]=n.clip||[0,0,0,0];
  return {left:clamp(n.x+l,0,width),right:clamp(n.x+n.w-r,0,width),
    top:clamp(n.y+t,0,height),bottom:clamp(n.y+n.h-b,0,height)};
}

// Resolve opaque paint on the two sides of an edge, including later overlays
// and the enclosing panel below a borderless card. Text ink does not obscure a
// continuous edge. Each scanline visits a pixel only until its owner is known.
function pagePaint(scene,width){
  const bands=new Map(),tall=[],cache=new Map();
  const band=y=>Math.floor(y/96);
  for(const [i,n] of scene.nodes.entries()){
    if(n.kind!=="image"&&(n.kind!=="box"||!n.bg&&!n.border))continue;
    const rect=bounds(n,width,scene.height);
    if(rect.left>=rect.right||rect.top>=rect.bottom)continue;
    const layer={i,n,rect,fill:n.kind==="image"?-2:rgb(n.ink??n.bg)};
    if(band(rect.bottom)-band(rect.top)>8){tall.push(layer);continue;}
    for(let j=band(rect.top);j<=band(rect.bottom);j++){
      if(!bands.has(j))bands.set(j,[]);
      bands.get(j).push(layer);
    }
  }
  const empty={owner:new Int32Array(width).fill(-1),color:new Int32Array(width).fill(rgb(scene.background))};
  empty.cover=empty.owner;
  function row(y){
    const local=bands.get(band(y));
    if(!local&&!tall.length)return empty;
    if(cache.has(y))return cache.get(y);
    const owner=new Int32Array(width).fill(-1),color=new Int32Array(width).fill(rgb(scene.background));
    const cover=new Int32Array(width).fill(-1);
    // Allocate blend accumulators only for scanlines which contain translucent paint.
    let blends;
    const next=new Int32Array(width+1);
    for(let x=0;x<=width;x++)next[x]=x;
    function open(i){
      while(next[i]!==i){next[i]=next[next[i]];i=next[i];}
      return i;
    }
    function paint(a,b,index,value,opacity=1){
      if(value===-1||opacity<=0)return;
      const end=clamp(Math.round(b),0,width);
      if(opacity<1&&!blends)blends=new Float32Array(width*4);
      for(let x=open(clamp(Math.round(a),0,width));x<end;x=open(x+1)){
        if(owner[x]<0)owner[x]=index;
        const offset=4*x,pending=blends?.[offset+3]||0;
        if(opacity<1){
          const contribution=(1-pending)*opacity;
          for(let i=0;i<3;i++)blends[offset+i]+=((value>>(i*8))&255)*contribution;
          blends[offset+3]+=contribution;
        }else{
          cover[x]=index;
          let mixed=value;
          if(pending&&value>=0){
            mixed=0;
            for(let i=0;i<3;i++)mixed|=Math.round(blends[offset+i]+((value>>(i*8))&255)*(1-pending))<<(i*8);
          }
          color[x]=mixed;
          next[x]=open(x+1);
        }
      }
    }
    let p=(local?.length||0)-1,q=tall.length-1;
    while((p>=0||q>=0)&&open(0)<width){
      const layer=q<0||p>=0&&local[p].i>tall[q].i?local[p--]:tall[q--];
      const {n,rect,i,fill}=layer;
      if(y<rect.top||y>=rect.bottom)continue;
      const radius=Math.min(n.radius||0,n.w/2,n.h/2);
      const dy=Math.max(0,radius-Math.min(y-n.y,n.y+n.h-y));
      const dx=radius-Math.sqrt(Math.max(0,radius*radius-dy*dy));
      const left=Math.max(rect.left,n.x+dx),right=Math.min(rect.right,n.x+n.w-dx);
      const [top,r,b,l]=n.border||[];
      if(top&&y<n.y+top[0])paint(left,right,i,rgb(top[2]??top[1]),alpha(top[2]));
      if(b&&y>=n.y+n.h-b[0])paint(left,right,i,rgb(b[2]??b[1]),alpha(b[2]));
      if(l)paint(left,Math.min(right,n.x+l[0]),i,rgb(l[2]??l[1]),alpha(l[2]));
      if(r)paint(Math.max(left,n.x+n.w-r[0]),right,i,rgb(r[2]??r[1]),alpha(r[2]));
      paint(left,right,i,fill,alpha(n.ink));
    }
    if(cache.size>=48)cache.delete(cache.keys().next().value);
    if(blends)paint(0,width,-1,rgb(scene.background));
    const result={owner,color,cover};
    cache.set(y,result);
    return result;
  }
  return row;
}

function rectCandidate(n,index,scene,width,row){
  if(n.kind!=="box"||n.marker)return;
  if((!n.bg&&!n.border?.[0])||n.clip?.[0]>0)return;
  const field=n.control==="field",button=n.control==="button";
  const rect=bounds(n,width,scene.height);
  const radius=Math.min(n.radius||0,n.w/2,n.h/2);
  const x0=Math.round(Math.max(rect.left,n.x+radius)),x1=Math.round(Math.min(rect.right,n.x+n.w-radius));
  const closed=n.border?.length===4&&n.border.every(e=>e&&e[0]>0);
  const depth=n.bg||closed?24:Math.max(1,Math.round(n.border[0][0]));
  const y=Math.round(n.y),h=Math.min(depth,Math.round(rect.bottom)-y);
  if(x1-x0<30||h<1||y<0||y>=scene.height)return;
  if(!field&&!button){
    if(n.h>900&&!closed||n.w>=width*.85&&n.h>=450)return;
  }
  const delta=Math.min(.25,n.h/2,n.border?.[0]?.[0]/2||.25);
  const above=row(n.y-.25),below=row(n.y+delta);
  let longest=0,start=x0,run=0;
  for(let x=x0;x<x1;x++){
    if(below.owner[x]===index&&contrast(above.color[x],below.color[x])){
      run++;
      if(run>longest){longest=run;start=x-run+1;}
    }else run=0;
  }
  if(longest<30)return;
  // Earlier freezes retained the appearance of inputs but not their role.
  const fieldShape=n.tag==="div"&&closed&&n.h>=18&&n.h<=60&&n.w>=2*n.h;
  const rank=field?110:button?100:fieldShape?99:n.tag==="table"?75:closed?72:60;
  return {x:start,y,w:longest,h,rank,owners:[index],native:false};
}

// Form membership comes from the source DOM. Geometry only decides which
// field and native submit share a row; the two painted edges stay independent.
function formPairs(boxes,scene,width){
  const fields=new Map(),pairs=new Map();
  const source=c=>scene.nodes[c.owners[0]];
  const group=n=>Number.isInteger(n.formGroup)&&n.formGroup>0;
  for(const c of boxes){
    const n=source(c);
    if(n.control!=="field"||!group(n))continue;
    if(!fields.has(n.formGroup))fields.set(n.formGroup,byHeight());
    fields.get(n.formGroup).add(c);
  }
  for(const button of boxes){
    const n=source(button);
    if(n.control!=="button"||!group(n)||!fields.has(n.formGroup))continue;
    const b=bounds(n,width,scene.height);
    let best,distance=Infinity;
    for(const field of fields.get(n.formGroup).near(button,8)){
      const f=bounds(source(field),width,scene.height);
      const height=Math.min(b.bottom-b.top,f.bottom-f.top);
      const separation=Math.max(b.left-f.right,f.left-b.right);
      const overlapY=Math.min(b.bottom,f.bottom)-Math.max(b.top,f.top);
      const maxGap=Math.min(32,height);
      if(overlapY<height*.7||separation< -1||separation>maxGap)continue;
      // Cropping and an overlay can leave most of a nominal control invisible.
      // Rounded corners alone may remove up to half a height from either edge.
      if(gap(field,button)>maxGap+height+1)continue;
      const d=Math.abs(separation)+2*Math.abs(field.y-button.y);
      if(d<distance){best=field;distance=d;}
    }
    if(best&&distance<(pairs.get(best)?.distance??Infinity))pairs.set(best,{button,distance});
  }
  return new Map([...pairs].map(([field,{button}])=>[field,button]));
}

function preferPanelEdges(boxes,scene,width){
  const panels=byHeight();
  for(const c of boxes){
    const n=scene.nodes[c.owners[0]];
    if(!n.control&&n.bg&&c.w<width*.85&&n.h>=80&&
       ["section","article","div","aside","figure","li","a","blockquote","fieldset"].includes(n.tag))panels.add(c);
  }
  for(const c of boxes){
    const n=scene.nodes[c.owners[0]];
    if(n.control!=="button"||n.formGroup!==undefined)continue;
    for(const panel of panels.near(c,24)){
      const p=scene.nodes[panel.owners[0]];
      if(panel.owners[0]>=c.owners[0]||panel.y>c.y||panel.w<2.5*c.w||panel.w-c.w<200)continue;
      if(n.x<p.x||n.x+n.w>p.x+p.w||n.y+n.h>p.y+p.h||overlaps(c,panel)<c.w*.9)continue;
      // An inset action on a painted card must not displace its longer edge.
      c.rank=Math.min(c.rank,panel.rank-1);
    }
  }
}
function duplicate(a,b){
  const dy=Math.abs(a.y-b.y),shared=overlaps(a,b);
  // Two independent intervals stay independent; never span an unpainted gap.
  return dy<=5&&shared>=Math.min(a.w,b.w)*.86||
    !a.native&&a.w>b.w*1.5&&dy<65&&shared>=b.w*.82;
}
function component(c){
  while(c.parent!==c){c.parent=c.parent.parent;c=c.parent;}
  return c;
}
function join(a,b){
  const p=component(a),q=component(b);
  if(p===q)return false;
  q.parent=p;
  return true;
}

export function selectPagePlatforms(tiles,scene,limits){
  const width=Math.min(scene.width,scene.contentWidth||scene.width);
  const row=pagePaint(scene,width),candidates=[],owners=new Map();
  for(const [i,n] of scene.nodes.entries()){
    if((n.kind==="text"||n.kind==="image")&&webId(n.tileId)&&!n.relay){
      if(!owners.has(n.tileId))owners.set(n.tileId,[]);
      owners.get(n.tileId).push(i);
    }
    const rect=rectCandidate(n,i,scene,width,row);
    if(rect)candidates.push(rect);
  }
  const pairs=formPairs(candidates,scene,width);
  const submits=new Set(pairs.values());
  preferPanelEdges(candidates,scene,width);
  for(const field of pairs.keys())field.rank++;
  const byId=new Map(tiles.map(t=>[t.id,t]));
  for(const [id,indices] of owners){
    const t=byId.get(id);
    if(!t)continue;
    const visible=indices.filter(i=>{
      const n=scene.nodes[i],rect=bounds(n,width,scene.height);
      if(Math.round(rect.left)!==t.x||Math.round(rect.top)!==t.y||Math.round(rect.right)!==t.x+t.w)return false;
      const roof=row(rect.top+Math.min(.25,(rect.bottom-rect.top)/2)).cover;
      for(let x=t.x;x<t.x+t.w;x++)if(roof[x]>i)return false;
      return true;
    });
    if(!visible.length)continue;
    const rank=visible.some(i=>scene.nodes[i].kind==="image")?104:90;
    candidates.push({...t,native:true,rank,owners:visible});
  }
  candidates.sort((a,b)=>b.rank-a.rank||a.y-b.y||a.x-b.x||b.w-a.w||a.owners[0]-b.owners[0]);
  const selected=[],skipped=[],nearby=byHeight();
  const accept=t=>{
    if(selected.length>=limits.maxTiles)throw Error("This page has more than "+limits.maxTiles+" platforms. Choose a shorter page.");
    t.parent=t;selected.push(t);nearby.add(t);
  };
  for(const c of candidates){
    if(submits.has(c))continue; // One density decision per pair, represented by its field.
    let replacement,duplicateEdge=false;
    for(const k of nearby.near(c,110)){
      if(duplicate(c,k)){duplicateEdge=true;break;}
      if(!easy(c,k))continue;
      // A wide original title/photo can still serve a separate lateral branch.
      if(c.native&&c.w>2*k.w&&Math.max(k.x-c.x,c.x+c.w-k.x-k.w)>220)continue;
      replacement=k;
    }
    if(duplicateEdge)continue;
    if(replacement){c.parent=replacement;skipped.push(c);}
    else accept(c);
  }

  // Thinning may remove the only real intermediate landing. Reconnect nearby
  // components through actual omitted edges, keeping genuinely empty gaps.
  let groups=selected.length;
  for(const t of selected)for(const k of nearby.near(t,maxRise)){
    if(reliable(t,k)&&join(t,k))groups--;
  }
  const waiting=new Map();
  function restore(c){
    if(c.restored)return;
    const home=c.parent;
    accept(c);join(c,home);c.restored=true;
  }
  for(const c of skipped){
    if(groups<=1)break;
    for(const t of nearby.near(c,maxRise)){
      if(component(c)!==component(t)&&reliable(c,t)){restore(c);join(c,t);groups--;}
    }
    // A single-jump neighbour of each island may form a diagonal two-jump
    // link even when neither reaches the other island's preferred landing.
    for(const [home,index] of waiting){
      if(component(c)===component(home))continue;
      for(const t of index.near(c,maxRise)){
        if(!reliable(c,t))continue;
        restore(c);restore(t);join(c,t);groups--;break;
      }
    }
    if(!c.restored){
      const home=component(c);
      if(!waiting.has(home))waiting.set(home,byHeight());
      waiting.get(home).add(c);
    }
  }
  const companions=selected.map(c=>pairs.get(c)).filter(Boolean);
  if(selected.length+companions.length>limits.maxTiles)throw Error("This page has more than "+limits.maxTiles+" platforms. Choose a shorter page.");
  selected.push(...companions);
  const selectedById=new Map(selected.filter(t=>t.native).map(t=>[t.id,t]));
  const output=tiles.filter(t=>selectedById.has(t.id)),ids=new Set(output.map(t=>t.id));
  const bindings=new Map();
  let serial=tiles.reduce((max,t)=>webId(t.id)?Math.max(max,+t.id.slice(4)):max,0);
  for(const c of selected.sort((a,b)=>a.owners[0]-b.owners[0])){
    let id=c.id;
    if(!c.native){
      const old=scene.nodes[c.owners[0]].tileId;
      id=webId(old)&&byId.has(old)&&!ids.has(old)&&!owners.has(old)?old:"web-"+(++serial);
      ids.add(id);
      output.push({id,art:"web",fixed:false,x:c.x,y:c.y,w:c.w,h:c.h,title:"",section:"",body:""});
    }
    for(const index of c.owners)bindings.set(index,id);
  }
  const reserved=new Set(bindings.keys());
  function visible(index,n,t){
    const ink=rgb(n.color);
    const opacity=alpha(n.color);
    if(ink<0||opacity<.035)return false;
    for(const y of [t.y+.5,t.y+t.h*.5,t.y+t.h-.5]){
      const paint=row(y);
      for(let x=t.x;x<t.x+t.w;x++){
        if(paint.cover[x]>index||!contrast(composite(ink,paint.color[x],opacity),paint.color[x]))return false;
      }
    }
    return true;
  }
  const relays=sourceRelays(output,scene,width,visible,skipped,reserved,limits.maxTiles);
  const spans=new Map();
  for(const r of relays){
    const prior=scene.nodes[r.index];
    const old=prior.relay&&prior.tileId;
    const id=webId(old)&&byId.has(old)&&!ids.has(old)?old:"web-"+(++serial);
    ids.add(id);bindings.set(r.index,id);spans.set(r.index,r.range);
    output.push({id,art:"web",fixed:false,x:r.x,y:r.y,w:r.w,h:r.h,title:"",section:"",body:""});
  }
  if(!output.length)throw Error("This page has no platforms. Try a page with visible text, images, or boxes.");
  const nodes=scene.nodes.map((node,i)=>{
    const id=bindings.get(i);
    if(!node.relay&&node.tileId===id&&!spans.has(i))return node;
    const {tileId,relay,tileGlyphs,...paint}=node;
    if(!id)return paint;
    if(!spans.has(i))return {...paint,tileId:id};
    const range=spans.get(i);
    return range?{...paint,tileId:id,relay:true,tileGlyphs:range}:{...paint,tileId:id,relay:true};
  });
  const frozen={...scene,nodes};
  return {tiles:output,scene:frozen};
}
