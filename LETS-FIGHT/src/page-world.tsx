import {assistSteps} from "../game/assist-steps.mjs";
import {memo,useEffect,useMemo,useLayoutEffect,useState,useRef,type CSSProperties,type ReactNode} from "react";
import {WIDTH,HEIGHT,LIP_LIFT} from "../game/arena.mjs";
import {CAMERA_BAND_HEIGHT} from "./page-viewport.mjs";
import {erasedIntervals,glyphAtId} from "../game/page-glyphs.mjs";
import {cutPoints,cutBounds,isCut,cutGapsAtY} from "../game/cut-shape.mjs";
import {installPlatformSkin} from "./platform-skin.mjs";
import {createPaperMask,usesSafariPaperAlpha} from "./paper-alpha.mjs";
import {mountSceneFonts,sceneFontStack} from "./page-fonts.mjs";
import {gradientCSS,shadowsCSS} from "./page-effects.mjs";
import {validClipInsets} from "./room-scene.mjs";
import type {Crater,WebTile} from "./platforms";
import "./page-world.css";

type Edge=[number,string,string?]|null;
type NodeRect={x:number;y:number;w:number;h:number;tag:string;tileId?:string;relay?:true;clip?:readonly [number,number,number,number]};
type Marker={type:"disc"|"circle"|"square";size:number;weight:number;lineHeight:number|"normal";color:string;fontStack:string[]};
type Box=NodeRect&{kind:"box";bg?:string;ink?:string;gradient?:{angle:number;stops:[number,string][]};shadows?:[number,number,number,number,string,boolean][];border?:Edge[];radius?:number;control?:"audio"|"button"|"field";formGroup?:number;marker?:Marker;alt?:string;corners?:number[]};
type Run=NodeRect&{kind:"text";text:string;color:string;size:number;family:string;weight:number;italic?:boolean;underline?:boolean;spacing?:number;baseline?:number;glyphs?:number[];tileGlyphs?:readonly [number,number];dir?:"rtl";fontStack?:string[];shadow?:[number,number,number,string]};
type Picture=NodeRect&{kind:"image";image:number;alt?:string;fit?:CSSProperties["objectFit"];position?:string;background?:true;corners?:number[]};
type Paint=Box|Run|Picture;
export type PageScene={version:1|2;width:number;height:number;contentWidth?:number;scale:number;offsetX:number;offsetY:number;background:string;nodes:Paint[];images:string[];fonts?:{family:string;weight:number;weightMax?:number;style:"normal"|"italic";unicodeRange?:string;data:string}[]};

const fits=new Set(["fill","cover","contain","none","scale-down"]);
const hex=(v:unknown)=>typeof v==="string"&&/^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(v)?v:undefined;
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
function bitmap(source:string){
  if(typeof source!=="string"||source.length>2_000_000)return undefined;
  const match=/^data:image\/(png|jpeg|gif|webp);base64,([a-z\d+/]+={0,2})$/i.exec(source);
  if(!match||match[2].length%4!==0)return undefined;
  const bytes=atob(match[2].slice(0,24));
  const kind=match[1].toLowerCase();
  const good=kind==="png"?bytes.startsWith("\x89PNG\r\n\x1a\n"):
    kind==="jpeg"?bytes.startsWith("\xff\xd8\xff"):
    kind==="gif"?bytes.startsWith("GIF87a")||bytes.startsWith("GIF89a"):
    bytes.startsWith("RIFF")&&bytes.slice(8,12)==="WEBP";
  return good?source:undefined;
}

function edge(value:Edge|undefined){
  if(!Array.isArray(value)||!finite(value[0])||value[0]<=0||!hex(value[1]))return undefined;
  return Math.min(48,value[0])+"px solid "+(hex(value[2])??value[1]);
}
type RangeOffsets={start:number;end:number;left:number;right:number};
function joiningClip(run:Run,ranges:RangeOffsets[]){
  if(!ranges.length)return undefined;
  // One shaped outline can span multiple graphemes. Its recorded caret
  // intervals preserve the unbroken original line in visual order.
  const overhang=1024,top=-overhang,bottom=run.h+overhang;
  const subpaths=[];
  let x=-overhang;
  for(const {left,right} of [...ranges].sort((a,b)=>a.left-b.left)){
    if(left>x)subpaths.push("M"+x+" "+top+"H"+left+"V"+bottom+"H"+x+"Z");
    x=Math.max(x,right);
  }
  subpaths.push("M"+x+" "+top+"H"+(run.w+overhang)+"V"+bottom+"H"+x+"Z");
  return 'path("'+subpaths.join(" ")+'")';
}
function LostInk({run,ranges,shadow}:{run:Run;ranges:RangeOffsets[];shadow?:string}){
  const line=useRef<HTMLSpanElement>(null);
  const [joined,setJoined]=useState<ReadonlySet<number>>(()=>new Set());
  const text=run.text;
  const clipped=ranges.filter(r=>joined.has(r.start)||/\p{Script=Arabic}|\p{Script=Syriac}/u.test(text.slice(r.start,r.end)));
  const separate=ranges.filter(r=>!clipped.includes(r));
  const clip=joiningClip(run,clipped);
  useLayoutEffect(()=>{
    let active=true;
    function detectLigatures(){
      const el=line.current;
      if(!el||!active)return;
      const scale=el.getBoundingClientRect().width/run.w;
      if(!scale)return;
      const marks=el.getElementsByClassName("page-lost-ink"),distorted=[];
      for(let i=0;i<marks.length;i++){
        const slot=separate[i],expected=slot.right-slot.left;
        const r=el.ownerDocument.createRange();r.selectNodeContents(marks[i]);
        const width=r.getBoundingClientRect().width/scale;
        // With some fonts an inline boundary assigns an entire ligature to
        // one node, leaving the other with zero width. Keep that cluster shaped.
        if(expected>0&&Math.abs(width-expected)>Math.max(.75,expected*.35))
          distorted.push(slot.start);
      }
      if(distorted.length)setJoined(previous=>new Set([...previous,...distorted]));
    }
    detectLigatures();
    if(line.current?.ownerDocument.fonts.status==="loading")line.current.ownerDocument.fonts.ready.then(detectLigatures);
    return ()=>{active=false;};
  },[run,ranges,joined]);
  const layerShadow=clip&&shadow&&run.shadow?"drop-shadow("+run.shadow[0]+"px "+run.shadow[1]+"px "+(run.shadow[2]/2)+"px "+run.shadow[3]+")":undefined;
  // Hide independent outlines as real characters, preserving neighboring overhang.
  const chunks=[];
  let offset=0;
  for(const {start,end} of separate){
    chunks.push(text.slice(offset,start),<span key={start} className="page-lost-ink">{text.slice(start,end)}</span>);
    offset=end;
  }
  chunks.push(text.slice(offset));
  return <span style={{display:"block",filter:layerShadow}}><span ref={line}
    style={{display:"block",clipPath:clip,textShadow:clip?undefined:shadow,
      textDecoration:run.underline?"underline":undefined}}>{chunks}</span></span>;
}
// A single SVG text run accepts one origin per character. Keep shaped runs
// (combining clusters, bidi and joining scripts) together in the native text
// renderer. Every CSS pixel in the list is already in room coordinates.
function positionedText(run:Run,ranges?:RangeOffsets[]){
  const glyphs=run.glyphs;
  if(!finite(run.baseline)||run.dir==="rtl"||!glyphs||glyphs.length!==3*run.text.length||
     !/^[\x20-\x7e\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Number}\p{Punctuation}\p{Zs}]+$/u.test(run.text))return;
  const x:number[]=[];
  for(let i=0;i<run.text.length;i++){
    if(glyphs[i*3]!==i+1)return;
    x.push(glyphs[i*3+1]);
  }
  let contents:ReactNode=run.text,readable=run.text;
  if(ranges?.length){
    const parts:ReactNode[]=[];
    let offset=0;
    readable="";
    for(const {start,end} of ranges){
      const surviving=run.text.slice(offset,start);
      readable+=surviving;
      parts.push(surviving,<tspan key={start} visibility="hidden">{run.text.slice(start,end)}</tspan>);
      offset=end;
    }
    const tail=run.text.slice(offset);
    readable+=tail;
    parts.push(tail);
    contents=parts;
  }
  return <>
    <svg className="page-positioned-text" width={run.w} height={run.h} aria-hidden="true" focusable="false">
      <text x={x.join(" ")} y={run.baseline} fill="currentColor" textDecoration={run.underline?"underline":undefined}>{contents}</text>
    </svg>
    {readable.trim()&&<span className="page-readable-text">{readable}</span>}
  </>;
}

function ScenePicture({n,bounds,tag,source}:{n:Picture;bounds:CSSProperties;tag?:string;source?:string}){
  const [failed,setFailed]=useState<string>();
  if(!source||source===failed){
    if(n.background||tag!=="img")return null;
    return <div data-paint-kind="box" data-page-image={n.image} data-source-tag={tag} data-page-tile={n.tileId}
      role={n.alt?"img":undefined} aria-label={n.alt||undefined} aria-hidden={n.alt?undefined:true}
      style={{...bounds,backgroundColor:"#d6d9e2"}}/>;
  }
  return <img data-paint-kind="image" data-page-image={n.image} data-source-tag={tag} data-page-tile={n.tileId} draggable={false}
    onError={()=>setFailed(source)} src={source} alt={typeof n.alt==="string"?n.alt:""} style={{...bounds,
      objectFit:n.fit&&fits.has(n.fit)?n.fit:"fill",
      objectPosition:typeof n.position==="string"&&/^-?\d+(?:\.\d+)?% -?\d+(?:\.\d+)?%$/.test(n.position)?n.position:"50% 50%"}}/>;
}

function paintNode(scene:PageScene,n:Paint,index:number,images:(string|undefined)[],ranges?:RangeOffsets[]){
  if(!n||![n.x,n.y,n.w,n.h].every(finite)||n.w<=0||n.h<=0)return null;
  const bounds:CSSProperties={left:n.x,top:n.y,width:n.w,height:n.h};
  const corners=n.kind==="text"?undefined:n.corners;
  if(corners?.length===8&&corners.every(finite)){
    const radius=(parity:number)=>corners.filter((_,i)=>i%2===parity).map(v=>v+"px").join(" ");
    bounds.borderRadius=radius(0)+" / "+radius(1);
  }
  if(n.clip!==undefined){
    if(scene.version!==2||!validClipInsets(n.clip,n.w,n.h))return null;
    // Preserve original borders, bitmap fit and glyph layout. A lost glyph
    // may also have a shaping clip of its own on a descendant.
    const inset="inset("+n.clip.map(value=>value+"px").join(" ")+")";
    bounds.clipPath=inset;
    bounds.WebkitClipPath=inset;
  }
  const tag=typeof n.tag==="string"&&/^[a-z][a-z\d-]{0,25}$/.test(n.tag)?n.tag:undefined;
  if(n.kind==="box"){
    const m=n.marker;
    if(m&&["disc","circle","square"].includes(m.type)&&finite(m.size)&&finite(m.weight)&&hex(m.color)&&
       (m.lineHeight==="normal"||finite(m.lineHeight))){
      return <div key={index} aria-hidden="true" data-paint-kind="box" data-page-marker={m.type} style={{...bounds,
        display:"list-item",listStyleType:m.type,listStylePosition:"outside",fontFamily:sceneFontStack(scene,m),
        fontSize:m.size,fontWeight:m.weight,lineHeight:m.lineHeight==="normal"?"normal":m.lineHeight+"px",color:m.color}}>{"\u200b"}</div>;
    }
    if(n.control==="audio")return <audio key={index} data-paint-kind="box" data-source-tag="audio" data-page-tile={n.tileId} controls preload="none" tabIndex={-1} aria-hidden="true" style={bounds}/>;
    const border=n.border??[];
    return <div key={index} data-paint-kind="box" data-source-tag={tag} data-page-tile={n.tileId} role={n.alt?"img":undefined}
      aria-label={n.alt||undefined} aria-hidden={n.alt?undefined:true}
      style={{...bounds,backgroundColor:hex(n.ink)??hex(n.bg),backgroundImage:gradientCSS(n.gradient),boxShadow:shadowsCSS(n.shadows),borderTop:edge(border[0]),borderRight:edge(border[1]),borderBottom:edge(border[2]),borderLeft:edge(border[3]),
        borderRadius:bounds.borderRadius??(finite(n.radius)?Math.max(0,n.radius):undefined)}}/>;
  }
  if(n.kind==="text"&&typeof n.text==="string"){
    const size=finite(n.size)?Math.min(512,Math.max(1,n.size)):16;
    const shadow=n.shadow;
    const textShadow=Array.isArray(shadow)&&shadow.length===4&&shadow.slice(0,3).every(finite)&&hex(shadow[3])
      ? shadow[0]+"px "+shadow[1]+"px "+Math.max(0,shadow[2])+"px "+shadow[3]:undefined;
    const positioned=positionedText(n,ranges);
    return <span key={index} data-paint-kind="text" data-page-run={index} data-source-tag={tag} data-page-tile={n.tileId}
      style={{...bounds,color:hex(n.color),fontSize:size,direction:n.dir==="rtl"?"rtl":undefined,textShadow:ranges?.length&&!positioned?undefined:textShadow,fontFamily:sceneFontStack(scene,n),fontStyle:n.italic?"italic":"normal",
        fontWeight:finite(n.weight)?Math.max(1,Math.min(1000,n.weight)):400,
        textDecoration:n.underline&&!positioned&&!ranges?.length?"underline":undefined,letterSpacing:finite(n.spacing)?n.spacing:undefined,lineHeight:n.h+"px"}}>{positioned??(ranges?.length?<LostInk run={n} ranges={ranges} shadow={textShadow}/>:n.text)}</span>;
  }
  if(n.kind==="image"&&Number.isInteger(n.image)){
    return <ScenePicture key={index} n={n} bounds={bounds} tag={tag} source={images[n.image]}/>;
  }
  return null;
}

// Keep one overscan band on both sides. Scroll transforms move every frame;
// the immutable source DOM changes only when the camera crosses a band.
export function pageWindow(scene:PageScene,cameraY=0,viewHeight=HEIGHT){
  if(scene.version!==2)return {top:0,bottom:HEIGHT};
  const band=CAMERA_BAND_HEIGHT,extent=Math.max(HEIGHT,scene.height);
  const height=finite(viewHeight)&&viewHeight>0?Math.min(viewHeight,extent):HEIGHT;
  const y=Math.max(0,Math.min(finite(cameraY)?cameraY:0,extent-height));
  // The camera publishes the start of a band. Cover the entire range it can
  // scroll within that band, plus overscan on both sides.
  const start=Math.floor(y/band)*band;
  return {
    top:Math.max(0,start-band),
    bottom:Math.min(extent,Math.ceil((start+band+height)/band)*band+band)
  };
}

// The source uses original world positions even on a long page. Only the
// containing window changes origin, so surviving text nodes keep stable keys.
const PageContent=memo(function PageContent({scene,top,bottom,damagedGlyphs}:{scene:PageScene;top:number;bottom:number;damagedGlyphs:number[]}){
  const erased=useMemo(()=>{
    const lines=new Map<number,RangeOffsets[]>();
    for(const id of new Set(damagedGlyphs)){
      const g=glyphAtId(scene,id);
      if(!g)continue;
      const ranges=lines.get(g.nodeIndex)??[];
      ranges.push({start:g.start,end:g.end,left:g.x-g.node.x,right:g.x-g.node.x+g.w});
      lines.set(g.nodeIndex,ranges);
    }
    for(const ranges of lines.values())ranges.sort((a,b)=>a.start-b.start);
    return lines;
  },[scene,damagedGlyphs]);
  useLayoutEffect(()=>mountSceneFonts(scene,document),[scene]);
  const images=useMemo(()=>scene.images.map(bitmap),[scene.images]);
  const full=scene.version===2;
  return <div className="page-world-source" style={{left:scene.offsetX,top:scene.offsetY-top,width:scene.width,
    height:full?0:scene.height,transform:"scale("+scene.scale+")"}}>
    {scene.nodes.map((node,index)=>full&&(node.y>bottom||node.y+node.h<top)?null:paintNode(scene,node,index,images,erased.get(index)))}
  </div>;
});

type CutBounds={left:number;right:number;top:number;bottom:number;path:string;points?:number[][]};

// A client that cannot parse a native CSS path draws every cut into one alpha
// bitmap. Both routes leave the same live page nodes mounted in the same order.
const probePath='path("M0 0H3V3H0Z M1 1A1 1 0 1 0 3 1A1 1 0 1 0 1 1Z")';
const nativePaperClip=typeof window==="undefined"||(!usesSafariPaperAlpha(window.navigator.userAgent)&&
  ["clip-path","-webkit-clip-path"].some(property=>window.CSS?.supports?.(property,probePath)));

function paperCuts(height:number,top:number,holes:Crater[],missing:WebTile[]){
  // Keep exactly two native clip containers mounted, including on an intact page.
  // Disjoint counterclockwise holes can share a clockwise outer path. Overlapping
  // holes in different containers subtract together rather than changing winding.
  const groups:CutBounds[][]=nativePaperClip?[[],[]]:[],extra:CutBounds[]=[];
  const seen=new Set<string>();
  function cut(shape:CutBounds){
    if(shape.right<=0||shape.left>=WIDTH||shape.bottom<=0||shape.top>=height||seen.has(shape.path))return;
    seen.add(shape.path);
    const group=groups.find(layer=>layer.every(other=>other.right<=shape.left||other.left>=shape.right||
      other.bottom<=shape.top||other.top>=shape.bottom));
    (group??extra).push(shape);
  }
  for(const hole of holes){
    if(!isCut(hole))continue;
    // A ragged circle, a ray's straight trench or a sword's fan (game/cut-shape.mjs).
    const b=cutBounds(hole),points=cutPoints(hole,top);
    // The native path uses nonzero winding. A ray traces its upper edge to
    // the right, and a fan with increasing angles sweeps clockwise on screen.
    // Orient them against the outer rectangle so both renderers cut a hole.
    if(hole.kind==="line"||(hole.kind==="fan"&&hole.a1!>hole.a0!))points.reverse();
    cut({left:b.left,right:b.right,top:b.top-top,bottom:b.bottom-top,points,
      path:points.map(([px,py],i)=>(i?"L":"M")+px+" "+py).join("")+"Z"});
  }
  for(const {x,y,w,h} of missing){
    const upper=y-top,right=x+w,bottom=upper+h;
    cut({left:x,right,top:upper,bottom,path:`M${x} ${upper}V${bottom}H${right}V${upper}Z`});
  }
  const paths=groups.map(group=>group.length?'path("M0 0H'+WIDTH+'V'+height+'H0Z '+group.map(s=>s.path).join(" ")+'")':undefined);
  return {paths,extra};
}

export function PaperCut({height,top=0,holes,missing=[],children}:{
  height:number;top?:number;holes:Crater[];missing?:WebTile[];children:ReactNode
}){
  const surface=useRef<HTMLDivElement>(null),mask=useRef<ReturnType<typeof createPaperMask>|null>(null);
  const {paths,extra}=paperCuts(height,top,holes,missing);
  const bitmapKey=extra.length?height+"|"+extra.map(s=>s.path).join("|"):"";
  useLayoutEffect(()=>{
    const el=surface.current;
    if(!el)return;
    const controller=createPaperMask(el);
    mask.current=controller;
    return ()=>{mask.current=null;controller.dispose();};
  },[]);
  useLayoutEffect(()=>{
    mask.current?.update(bitmapKey,top,height,extra);
  },[bitmapKey,top,height]);
  return <div className="paper-cut-layer" ref={surface} style={{clipPath:paths[0],WebkitClipPath:paths[0]}}>
    <div className="paper-cut-layer" style={{clipPath:paths[1],WebkitClipPath:paths[1]}}>{children}</div>
  </div>;
}

const CroppedPlatformEdges=memo(function CroppedPlatformEdges({scene,tiles}:{scene:PageScene;tiles:WebTile[]}){
  // Earlier cropped imports use a hint only where the source has no visible edge.
  const native=new Set<string>();
  for(const n of scene.nodes){
    if(!n.tileId||!(n.kind==="box"||n.kind==="image"))continue;
    const tile=tiles.find(t=>t.id===n.tileId);
    if(!tile||Math.abs(scene.offsetY+n.y*scene.scale-tile.y)>2)continue;
    if(n.kind==="image"||n.border?.[0]?.[0]||n.bg&&hex(n.bg)!==hex(scene.background))native.add(tile.id);
  }
  return <div className="page-world-edges" aria-hidden="true">
    {tiles.map(t=><div key={t.id} data-platform={t.id} data-fixed={!!t.fixed} data-native-edge={native.has(t.id)}
      style={{left:t.x,top:t.y,width:t.w,height:t.h}}/>)}
  </div>;
});

type Support={tile:WebTile;height:number;corners:boolean;text:boolean};
function sourceSupports(scene:PageScene,tiles:WebTile[]):Support[]{
  const byId=new Map(tiles.map(t=>[t.id,t]));
  const supports=new Map<string,Support>();
  for(const node of scene.nodes){
    if(!node.tileId||supports.has(node.tileId))continue;
    const tile=byId.get(node.tileId);
    if(!tile||!/^web-\d+$/.test(tile.id))continue;
    const [top,right,bottom,left]=node.clip??[0,0,0,0];
    // Earlier frozen rooms may contain other, unbound geometry. A mark
    // needs a matching visible source edge, within the game's pixel rounding.
    if(tile.y!==Math.max(0,Math.round(node.y+top))||tile.x<Math.round(node.x+left)||
       tile.x+tile.w>Math.round(node.x+node.w-right))continue;
    const visibleHeight=node.y+node.h-bottom-tile.y;
    if(visibleHeight<=0)continue;
    const corners=node.kind==="image"||node.kind==="box"&&visibleHeight>64;
    supports.set(tile.id,{tile,corners,text:node.kind==="text",height:corners?Math.min(8,visibleHeight):visibleHeight});
  }
  return Array.from(supports.values());
}

// Clip the entire outline over a lost piece of its original standing edge.
// In particular a tall title must not retain a detached lower border.
const LIP_ROOM=40;
function survivingFrame(tile:WebTile,height:number,missing:number[][],holes:Crater[]){
  const start=tile.x,end=start+tile.w;
  const cuts=missing.slice();
  // only where a hole really crosses the standing edge: a round crater, a ray's
  // straight trench or a sword's fan (not the whole circle the fan belongs to)
  for(const hole of holes)if(isCut(hole))cuts.push(...cutGapsAtY(hole,tile.y-LIP_LIFT,start,end));
  if(!cuts.length)return undefined;
  cuts.sort((a,b)=>a[0]-b[0]);
  const pieces:string[]=[];
  // The platform's mossy lip stands above its top edge and may hang below: keep
  // that room inside each surviving piece.
  const retain=(a:number,b:number)=>pieces.push("M"+(a-start)+" -"+LIP_ROOM+"H"+(b-start)+"V"+(height+LIP_ROOM)+"H"+(a-start)+"Z");
  let left=start;
  for(const [a,b] of cuts){
    if(b<=left||a>=end)continue;
    if(a>left)retain(left,a);
    left=Math.max(left,b);
    if(left>=end)break;
  }
  if(left<end)retain(left,end);
  return pieces.length?'path("'+pieces.join(" ")+'")':null;
}

const SourceOutlines=memo(function SourceOutlines({scene,tiles,damagedGlyphs,holes,broken,top,bottom}:{
  scene:PageScene;tiles:WebTile[];damagedGlyphs:number[];holes:Crater[];broken:string[];top:number;bottom:number
}){
  const supports=useMemo(()=>sourceSupports(scene,tiles),[scene,tiles]);
  const erased=useMemo(()=>erasedIntervals(scene,damagedGlyphs),[scene,damagedGlyphs]);
  return <>{supports.map(s=>{
    const {tile,height,corners,text}=s;
    if(tile.y-LIP_ROOM>=bottom||tile.y+height+LIP_ROOM<=top||broken.includes(tile.id))return null;
    const clip=survivingFrame(tile,height,erased.get(tile.id)??[],holes);
    if(clip===null)return null;
    return <span key={tile.id} data-page-support={tile.id} data-top-only={corners||undefined} data-text-edge={text||undefined}
      className="page-support" aria-hidden="true" style={{left:tile.x,top:tile.y-top,width:tile.w,height,
        clipPath:clip,WebkitClipPath:clip}}/>;
  })}</>;
});

const supportStepId=/^step-[1-9]\d*$/;
const isBookmark=(tile:WebTile)=>supportStepId.test(tile.id);
const bookmarkHeight=8;

type PageProps={damagedGlyphs:number[];scene:PageScene;tiles:WebTile[];craters:Crater[];broken:string[];cameraY?:number;viewHeight?:number};
export function PageWorld({damagedGlyphs,scene,tiles,craters,broken,cameraY,viewHeight}:PageProps){
  useEffect(()=>installPlatformSkin(),[]);
  const full=scene.version===2;
  const {top,bottom}=pageWindow(scene,cameraY,viewHeight),height=bottom-top;
  const holes=full?craters.filter(c=>{if(!isCut(c))return false;const b=cutBounds(c);return b.top-1<=bottom&&b.bottom+1>=top;}):craters;
  const missing=broken.length?tiles.filter(t=>broken.includes(t.id)&&(!full||!isBookmark(t)&&t.y<=bottom&&t.y+t.h>=top)):[];
  // the planner's steps and the assist steps, both drawn as floating strips of moss
  const allSteps=useMemo(()=>[...tiles.filter(isBookmark),...assistSteps(tiles)],[tiles]);
  const steps=useMemo(()=>allSteps.filter(t=>t.y-LIP_ROOM<bottom&&t.y+Math.min(bookmarkHeight,t.h)+LIP_ROOM>top&&!broken.includes(t.id)),[allSteps,top,bottom,broken]);

  return <div className="page-world" data-renderer="page-world" data-full-page={full} style={full?{height:Math.max(HEIGHT,scene.height)}:undefined}>
    <div className="page-world-surface" data-world-top={top} data-world-bottom={bottom} style={{top,height,bottom:"auto"}}>
      <PaperCut height={height} top={top} holes={holes} missing={missing}>
        <div className="page-world-paper" style={{backgroundColor:hex(scene.background)??"#ffffff"}}/>
        <PageContent damagedGlyphs={damagedGlyphs} scene={scene} top={top} bottom={bottom}/>
        {full&&<SourceOutlines scene={scene} tiles={tiles} damagedGlyphs={damagedGlyphs} holes={holes} broken={broken} top={top} bottom={bottom}/>}
        {steps.map(t=>{
          const h=Math.min(bookmarkHeight,t.h),clip=survivingFrame(t,h,[],holes);
          if(clip===null)return null;
          return <span key={t.id} className="page-bookmark" {...(t.id.startsWith("assist-")?{"data-page-assist":t.id}:{"data-page-step":t.id})} aria-hidden="true"
            style={{left:t.x,top:t.y-top,width:t.w,height:h,clipPath:clip,WebkitClipPath:clip}}/>;
        })}
        {!full&&<CroppedPlatformEdges scene={scene} tiles={tiles}/>}
      </PaperCut>
    </div>
  </div>;
}
