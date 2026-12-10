import {useEffect,useRef,useState,type ReactNode,type ButtonHTMLAttributes} from "react";
import {slab,blade,ransom,gridURL,drawGrid,PAL,type Grid} from "../game/menu-art.mjs";
import "./pixel-ui.css";
import {play} from "./sound.mjs";

// Screen pixels per sprite pixel for the menus.
export const UI_PX=2;
const {K,W,R,M:MAG}=PAL;

// Inter Black must be loaded before cut-out letters are made from it.
let fontsReady:Promise<unknown>|null=null;
export function useInter(){
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    let live=true;
    fontsReady??=Promise.all(["900 20px Inter","500 13px Inter","600 13px Inter","700 11px Inter"]
      .map(f=>document.fonts?.load(f).catch(()=>null))).catch(()=>null);
    void fontsReady.then(()=>{if(live)setReady(true);});
    return ()=>{live=false;};
  },[]);
  return ready;
}

type Variants=Record<string,(w:number,h:number)=>Grid>;
// A layer that fills its parent with pixel art drawn to the parent's size: each
// variant becomes a --skin-<name> custom property for the stylesheet to choose from.
export function Skin({variants,className}:{variants:Variants;className:string}){
  const ref=useRef<HTMLSpanElement>(null),make=useRef(variants);
  make.current=variants;
  const key=Object.keys(variants).join();
  useEffect(()=>{
    const el=ref.current;
    if(!el)return;
    let last="";
    const draw=()=>{
      if(!el.offsetWidth)return;
      const w=Math.max(6,Math.round(el.offsetWidth/UI_PX)),h=Math.max(6,Math.round(el.offsetHeight/UI_PX)),size=w+"x"+h;
      if(size===last)return;
      last=size;
      for(const [name,fn] of Object.entries(make.current)){
        const url=gridURL(fn(w,h));
        if(url)el.style.setProperty("--skin-"+name,'url("'+url+'")');
      }
      el.style.backgroundSize=w*UI_PX+"px "+h*UI_PX+"px";
    };
    const ro=new ResizeObserver(draw);
    ro.observe(el);draw();
    return ()=>ro.disconnect();
  },[key]);
  return <span ref={ref} className={className} aria-hidden="true"/>;
}

export function PixelCanvas({grid,px=UI_PX,className,label}:{grid:Grid|null;px?:number;className?:string;label?:string}){
  const ref=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const cv=ref.current,c=cv?.getContext("2d");
    if(!cv||!c||!grid)return;
    cv.width=grid.w*px;cv.height=grid.h*px;
    drawGrid(c,grid,0,0,px);
  },[grid,px]);
  return <canvas ref={ref} className={className} role={label?"img":undefined} aria-label={label} aria-hidden={label?undefined:true}/>;
}

// Cut-out letters, made once Inter is in.
export function Ransom({text,cap,seed,tiles=0.4,className}:{text:string;cap:number;seed?:number;tiles?:number;className?:string}){
  const ready=useInter();
  const [grid,setGrid]=useState<Grid|null>(null);
  useEffect(()=>{if(ready)setGrid(ransom(text,{cap,seed:seed??text.length*3+1,tiles}));},[ready,text,cap,seed,tiles]);
  return <PixelCanvas grid={grid} className={className}/>;
}

// A section label: cut-out letters, all on white tiles.
export function Tag({text}:{text:string}){
  return <span className="pm-tag"><Ransom text={text} cap={8} seed={text.length+2} tiles={1}/><span className="sr-only">{text}</span></span>;
}

// A white blade across the panel, ending in a square dot.
export function Blade(){
  const ref=useRef<HTMLDivElement>(null),[w,setW]=useState(0);
  useEffect(()=>{
    const el=ref.current;
    if(!el)return;
    const ro=new ResizeObserver(()=>setW(Math.max(0,Math.round(el.clientWidth/UI_PX))));
    ro.observe(el);
    return ()=>ro.disconnect();
  },[]);
  const [grid,setGrid]=useState<Grid|null>(null);
  useEffect(()=>{if(w>20)setGrid(blade(w));},[w]);
  return <div ref={ref} className="pm-blade"><PixelCanvas grid={grid}/></div>;
}

// The panel: a black slab with a white edge, a red slab behind it.
export function Panel({children,className="",label,labelledBy,dialog=false,width,head,onBack}:{children:ReactNode;className?:string;label?:string;labelledBy?:string;dialog?:boolean;width?:number;head?:string;onBack?:()=>void}){
  return <section className={"pm pixel "+(head?"pm-titled ":"")+className} role={dialog?"dialog":undefined} aria-modal={dialog||undefined} aria-label={label} aria-labelledby={labelledBy}
    style={width?{width:"min("+width+"px, calc(100% - 30px))"}:undefined}>
    <span className="pm-red"><Skin className="pm-skin" variants={{base:(w,h)=>slab(w,h,{fill:R,edge:R,edgeW:0,lean:8,tilt:5,flip:true})}}/></span>
    <div className="pm-body">
      <Skin className="pm-skin" variants={{base:(w,h)=>slab(w,h,{lean:6,tilt:3})}}/>
      {head&&<span className="pm-heading" aria-hidden="true"><Ransom text={head} cap={20} seed={9} tiles={0.5}/></span>}
      {onBack&&<Chip className="pm-back" onPress={onBack}>◀ Back</Chip>}
      {children}
    </div>
  </section>;
}

// A slab button. Pressing it flashes white before the action runs, so the press shows.
type ButtonProps=Omit<ButtonHTMLAttributes<HTMLButtonElement>,"onClick"|"children">&{label:string;cap?:number;tone?:"red"|"black";onPress?:()=>void;className?:string};
export function PixelButton({label,cap=11,tone="black",onPress,className="",disabled,type="button",...rest}:ButtonProps){
  const [flash,setFlash]=useState(false),red=tone==="red";
  const timer=useRef(0);
  useEffect(()=>()=>window.clearTimeout(timer.current),[]);
  // A submit button submits at once (the form decides what happens); the flash still shows.
  return <button type={type} {...rest} disabled={disabled} className={"pm-btn "+(red?"pm-red-btn ":"")+(flash?"flash ":"")+className}
    onClick={()=>{if(disabled)return;play("pick");setFlash(true);
      timer.current=window.setTimeout(()=>{setFlash(false);if(type!=="submit")onPress?.();},140);}}>
    <Skin className="pm-shade" variants={{base:(w,h)=>slab(w,h,{fill:red?MAG:R,edge:red?MAG:R,edgeW:0,lean:5,tilt:2})}}/>
    <Skin className="pm-face" key={tone} variants={{base:(w,h)=>slab(w,h,{fill:red?R:K,edge:W,lean:5,tilt:2}),flash:(w,h)=>slab(w,h,{fill:W,edge:W,lean:5,tilt:2})}}/>
    <Ransom text={label.toUpperCase()} cap={cap} className="pm-label"/>
    <span className="sr-only">{label}</span>
  </button>;
}

// A small white chip with an Inter label.
export function Chip({children,onPress,className="",...rest}:Omit<ButtonHTMLAttributes<HTMLButtonElement>,"onClick">&{onPress?:()=>void}){
  const [flash,setFlash]=useState(false),timer=useRef(0);
  useEffect(()=>()=>window.clearTimeout(timer.current),[]);
  return <button type="button" {...rest} className={"pm-chip "+(flash?"flash ":"")+className}
    onClick={()=>{play("move");setFlash(true);onPress?.();timer.current=window.setTimeout(()=>setFlash(false),180);}}>
    <Skin className="pm-face" variants={{base:(w,h)=>slab(w,h,{fill:W,edge:W,edgeW:0,lean:3}),
      hover:(w,h)=>slab(w,h,{fill:"#ffffff",edge:MAG,edgeW:1,lean:3}),flash:(w,h)=>slab(w,h,{fill:MAG,edge:MAG,edgeW:0,lean:3})}}/>
    <span className="pm-chip-text">{children}</span>
  </button>;
}

// A colour to pick: a small slab of that colour, white-edged when chosen.
export function Swatch({color,name,chosen,disabled,onPick}:{color:string;name:string;chosen:boolean;disabled?:boolean;onPick:()=>void}){
  return <button type="button" className="pm-swatch" aria-label={name} title={name} aria-pressed={chosen} disabled={disabled} onClick={onPick}>
    <Skin className="pm-face" variants={{base:(w,h)=>slab(w,h,{fill:color,edge:K,edgeW:1,lean:2}),on:(w,h)=>slab(w,h,{fill:color,edge:W,edgeW:2,lean:2})}}/>
  </button>;
}
export function Field({label,children}:{label:string;children:ReactNode}){
  return <label className="pm-field">{label}<span className="pm-input">{children}</span></label>;
}

// Phones get a single column and smaller headings.
export function useSmall(){
  const [small,setSmall]=useState(()=>typeof innerWidth==="number"&&innerWidth<560);
  useEffect(()=>{
    const fit=()=>setSmall(innerWidth<560);
    addEventListener("resize",fit);
    return ()=>removeEventListener("resize",fit);
  },[]);
  return small;
}
