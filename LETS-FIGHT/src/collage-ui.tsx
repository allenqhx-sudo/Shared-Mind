import {useEffect,useRef,useState,useMemo,type ReactNode,type KeyboardEvent,type ButtonHTMLAttributes} from "react";
import {collage,plate,tileWord,cutWord,brushX,starPatch,towersBW,FONTS,C,COLLAGE_FONTS} from "../game/collage-art.mjs";
import {PixelCanvas,Skin,UI_PX} from "./pixel-ui";
import {Backdrop,coverBackdrop} from "./backdrop";
import type {Grid} from "../game/menu-art.mjs";
import "./collage-ui.css";
import {play,soundSettings,onSoundSettings,setSound,setMusicOn,setSoundVolume,setMusicVolume} from "./sound.mjs";

// Screens in the cut-out collage style: the lava dungeon behind, cut-out titles,
// menus whose chosen item turns red on a white box, and info on white-headed cards.

let loading:Promise<unknown>|null=null;
// The display fonts the cut-out letters are made from.
export function useCollageFonts(){
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    let live=true;
    loading??=Promise.all([...COLLAGE_FONTS,'800 20px Montserrat','700 20px "Zilla Slab"',"900 20px Inter","500 13px Inter","600 13px Inter","400 15px Anton"]
      .map(f=>document.fonts?.load(f).catch(()=>null)));
    void loading.then(()=>{if(live)setReady(true);});
    return ()=>{live=false;};
  },[]);
  return ready;
}
// Wide screens draw the art at two screen pixels per pixel, phones at one.
export function useScreenSize(){
  const read=()=>({w:typeof innerWidth==="number"?innerWidth:1200,h:typeof innerHeight==="number"?innerHeight:800});
  const [size,setSize]=useState(read);
  useEffect(()=>{const fit=()=>setSize(read());addEventListener("resize",fit);return ()=>removeEventListener("resize",fit);},[]);
  // k shrinks cut-out lettering on narrower windows (full size from 1280 pixels wide)
  const one=size.w>=900;
  return {...size,px:size.w<700?1:UI_PX,small:!one,k:Math.min(1,Math.max(0.62,one?size.w/1280:size.w/1000))};
}

// Art made once the fonts are in (null before).
function useArt<T>(make:()=>T,deps:unknown[]):T|null{
  const ready=useCollageFonts();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(()=>ready?make():null,[ready,...deps]);
}

// The lava dungeon, with its edges darkened so the letters stand out.
export function Lava(){
  useEffect(()=>coverBackdrop(),[]);
  return <><Backdrop seed="title" theme="lava" className="cl-lava" cover/><div className="cl-shade" aria-hidden="true"/></>;
}

const SMALL=[FONTS[0],FONTS[1],FONTS[3]];
const bareOpts=(cap:number,seed:number)=>({cap,seed,styles:["bare"],mix:0.2,jitter:0.12,turn:0.1,fonts:cap<15?SMALL:FONTS});
// A heading of white cut-out letters with a black outline and a white ring.
export function CutTitle({text,cap:full,seed=3,px}:{text:string;cap:number;seed?:number;px:number}){
  const {k}=useScreenSize(),cap=Math.round(full*k);
  const grid=useArt(()=>collage(text,{...bareOpts(cap,seed),mix:0.3}),[text,cap,seed]);
  return <h1 className="cl-title"><PixelCanvas grid={grid} px={px}/><span className="sr-only">{text}</span></h1>;
}
export function Sub({children}:{children:ReactNode}){
  return <p className="cl-sub"><span>{children}</span></p>;
}
export function Hint({children}:{children:ReactNode}){
  return <div className="cl-hint" aria-hidden="true">{children}</div>;
}

export type Item={key:string;label:string;name?:string;cap?:number;onPick?:()=>void;disabled?:boolean;type?:"button"|"submit";describedBy?:string;live?:boolean};
// A menu: unselected items are white cut-outs, the chosen one red on a white box with
// a black shadow. Arrow keys move the choice; Enter or a click picks it.
export function CollageMenu({items,px,cap=16,label,autoFocus=false}:{items:Item[];px:number;cap?:number;label:string;autoFocus?:boolean}){
  const {k}=useScreenSize();
  const [index,setIndex]=useState(0);
  const refs=useRef<(HTMLButtonElement|null)[]>([]);
  useEffect(()=>{if(index>=items.length)setIndex(0);},[items.length,index]);
  const move=(e:KeyboardEvent)=>{
    if(e.key!=="ArrowDown"&&e.key!=="ArrowUp")return;
    e.preventDefault();
    const n=items.length,step=e.key==="ArrowDown"?1:-1;
    let i=index;
    for(let k=0;k<n;k++){i=(i+step+n)%n;if(!items[i].disabled)break;}
    setIndex(i);refs.current[i]?.focus();play("move");
  };
  return <ul className="cl-menu" aria-label={label} onKeyDown={move}>
    {items.map((it,i)=><li key={it.key} style={{marginLeft:i*(px>1?22:11)}}>
      <MenuItem item={it} cap={Math.round((it.cap??cap)*k)} px={px} on={i===index} seed={10+i*4} autoFocus={autoFocus&&i===0}
        bind={el=>{refs.current[i]=el;}} onChoose={()=>{if(i!==index&&!it.disabled)play("move");setIndex(i);}}/>
    </li>)}
  </ul>;
}
function MenuItem({item,cap,px,on,seed,autoFocus,bind,onChoose}:{item:Item;cap:number;px:number;on:boolean;seed:number;autoFocus:boolean;bind:(el:HTMLButtonElement|null)=>void;onChoose:()=>void}){
  const [pick,setPick]=useState(false),timer=useRef(0);
  useEffect(()=>()=>window.clearTimeout(timer.current),[]);
  const c=px>1?cap:Math.max(8,Math.round(cap*1.3));
  const art=useArt(()=>{
    const fonts=c<15?SMALL:FONTS,opts={cap:c,seed,mix:0.2,jitter:0.12,turn:0.1,fonts};
    const off=collage(item.label.toUpperCase(),{...opts,styles:["bare"]}),onG=collage(item.label.toUpperCase(),{...opts,styles:["bareRed"],outer:false});
    const w=onG.w+22,h=onG.h+10;
    return {off,on:onG,box:plate(w,h,{fill:C.W,border:C.W,bw:0,outline:C.K,lean:7}) as Grid,shadow:plate(w,h,{fill:C.K,border:C.K,bw:0,outline:null,lean:7}) as Grid};
  },[item.label,c,seed]);
  return <button ref={bind} type={item.type??"button"} className={"cl-item"+(on?" on":"")+(pick?" pick":"")} disabled={item.disabled} autoFocus={autoFocus}
    aria-describedby={item.describedBy} aria-live={item.live?"polite":undefined}
    onPointerEnter={onChoose} onFocus={onChoose}
    onClick={e=>{
      if(item.disabled)return;
      play(item.key==="back"?"back":"pick");
      setPick(true);
      if(item.type==="submit"){timer.current=window.setTimeout(()=>setPick(false),160);return;}
      e.preventDefault();
      timer.current=window.setTimeout(()=>{setPick(false);item.onPick?.();},160);
    }}>
    <span className="sr-only">{item.name??item.label}</span>
    {art&&<>
      <PixelCanvas grid={art.shadow} px={px} className="cl-shadow"/>
      <PixelCanvas grid={art.box} px={px} className="cl-box"/>
      <PixelCanvas grid={art.on} px={px} className="cl-on"/>
      <PixelCanvas grid={art.off} px={px} className="cl-off"/>
    </>}
  </button>;
}

// A card: a white heading plate over a black body plate. The heading turns red while
// something inside it has focus.
const HEAD={base:(w:number,h:number)=>plate(w,h,{fill:C.W,border:C.W,bw:0,lean:5}),red:(w:number,h:number)=>plate(w,h,{fill:C.R,border:C.W,bw:1,lean:5})};
const BODY={base:(w:number,h:number)=>plate(w,h,{fill:C.K,border:C.W,bw:2,lean:6,tilt:2})};
export function Card({head,children,className="",id}:{head:string;children:ReactNode;className?:string;id?:string}){
  return <section className={"cl-card "+className} aria-labelledby={id}>
    <h2 className="cl-head" id={id}><Skin className="cl-skin" variants={HEAD}/>{head}</h2>
    <div className="cl-body"><Skin className="cl-skin" variants={BODY}/>{children}</div>
  </section>;
}
export function CardInput(props:React.InputHTMLAttributes<HTMLInputElement>&{inputRef?:React.Ref<HTMLInputElement>}){
  const {inputRef,...rest}=props;
  return <input ref={inputRef} className="cl-input" {...rest}/>;
}

// ---- the start screen's title ------------------------------------------------------
// LET'S FIGHT! in tiles on one white backing; above it ON ANY WEB PAGE in pasted
// cut-outs (ON small and red); a red brush X over the end; black and white towers
// peeking out behind.
export function GameTitle({px,width}:{px:number;width:number}){
  const cap=px>1?Math.max(16,Math.min(38,Math.round(width/34))):Math.max(14,Math.min(30,Math.round(width/17)));
  const art=useArt(()=>{
    const word=tileWord("LET'S FIGHT!",{cap,seed:5});
    const line=cutWord("ON ANY WEB PAGE",{cap:Math.round(cap*0.68),seed:12,red:["ON"],lower:0.3});
    const xs=Math.round(cap*2);
    return {word,line,x:brushX(xs),xs,towers:towersBW(Math.round(word.w*0.8),Math.round(word.h*1.5),7)};
  },[cap]);
  if(!art)return <div className="cl-game-title" style={{height:cap*px*2.4}}><h1 className="sr-only">Let's Fight! On any web page</h1></div>;
  const {word,line,x,xs,towers}=art;
  return <div className="cl-game-title" style={{width:word.w*px,height:word.h*px}}>
    <h1 className="sr-only">Let's Fight! On any web page</h1>
    <div className="cl-towers" style={{left:Math.round(word.w*0.28)*px,top:-Math.round(towers.h*0.55)*px}}><PixelCanvas grid={towers} px={px}/></div>
    <div className="cl-word"><PixelCanvas grid={word} px={px}/></div>
    <div className="cl-line" style={{left:Math.round(word.w*0.07)*px,top:-(line.h-Math.round(cap*0.14))*px}}><PixelCanvas grid={line} px={px}/></div>
    <div className="cl-x" style={{left:(word.w-Math.round(xs*0.9))*px,top:-Math.round(xs*0.66)*px}}><PixelCanvas grid={x} px={px}/></div>
  </div>;
}
// Black and white star patches in three corners of the screen.
export function StarCorners({width,height}:{width:number;height:number}){
  const w=Math.max(60,Math.round(width/2*0.24)),h=Math.max(60,Math.round(height/2*0.3));
  const grids=useMemo(()=>({tl:starPatch(w,h,w+14,"tl"),br:starPatch(w,h,w+14,"br"),bl:starPatch(Math.round(w*0.6),Math.round(h*0.6),w+14,"bl")}),[w,h]);
  return <div className="cl-stars" aria-hidden="true">
    <span className="tl"><PixelCanvas grid={grids.tl}/></span>
    <span className="br"><PixelCanvas grid={grids.br}/></span>
    <span className="bl"><PixelCanvas grid={grids.bl}/></span>
  </div>;
}
export type {ButtonHTMLAttributes};

// "opening" while a screen arrives; dropped after its animations, so nothing of
// them is left on it.
export function useOpening(){
  const [on,setOn]=useState(true);
  useEffect(()=>{const t=window.setTimeout(()=>setOn(false),1500);return ()=>window.clearTimeout(t);},[]);
  return on?" opening":"";
}

// Sound and music switches, for the start screen's corner.
export function useSoundSettings(){
  const [state,set]=useState(soundSettings);
  useEffect(()=>onSoundSettings(set),[]);
  return state;
}
export function SoundSwitch(){
  const {sound,music}=useSoundSettings();
  return <div className="cl-sound" role="group" aria-label="Sound">
    <button type="button" aria-pressed={sound} onClick={()=>{setSound(!sound);play("move");}}>Sound {sound?"on":"off"}</button>
    <button type="button" aria-pressed={music} onClick={()=>{setMusicOn(!music);play("move");}}>Music {music?"on":"off"}</button>
    <Volumes/>
  </div>;
}
// Volume sliders for music and effects, 0 to 100.
export function Volumes({className="cl-volumes"}:{className?:string}){
  const {sound,music,soundVolume,musicVolume}=useSoundSettings();
  const row=(label:string,on:boolean,value:number,set:(v:number)=>void,test?:boolean)=>
    <label className={on?"":"off"}><span>{label}</span>
      <input type="range" min={0} max={100} step={5} value={on?Math.round(value*100):0} aria-valuetext={on?Math.round(value*100)+"%":"off"}
        onChange={e=>set(+e.currentTarget.value/100)} onPointerUp={()=>{if(test)play("hit");}} onKeyUp={()=>{if(test)play("hit");}}/>
      <b>{on?Math.round(value*100):0}</b></label>;
  return <div className={className}>
    {row("Music",music,musicVolume,setMusicVolume)}
    {row("Sound",sound,soundVolume,setSoundVolume,true)}
  </div>;
}
