import {useEffect,useRef} from "react";
import {drawBackdrop,pickTheme} from "../game/backdrop-art.mjs";

// While a full-screen menu covers the game, the game's own backdrop stops drawing.
let covers=0;
export function coverBackdrop(){covers++;return ()=>{covers--;};}
export function covered(){return covers>0;}

const FLICKER=1000/12;
// The pixel dungeon wall behind the page, filling the whole game area. The theme
// comes from the room, so everyone in it sees the same one; the torches flicker.
// The wall is drawn once (and again when the size changes); after that only the
// torches are redrawn, twelve times a second, each in its own small patch.
export function Backdrop({seed,theme:fixed,className="sky backdrop",cover=false}:{seed:string;theme?:string;className?:string;cover?:boolean}){
  const canvas=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const el=canvas.current,c=el?.getContext("2d");
    if(!el||!c)return;
    const theme=fixed??pickTheme(seed),still=globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    let id=0,w=0,h=0,ratio=1,whole=true,last=-Infinity;
    const draw=(now:number)=>{
      id=still?0:requestAnimationFrame(draw);
      if(!cover&&covers>0){whole=true;return;}
      const cw=el.clientWidth,ch=el.clientHeight,r=Math.max(1,Math.round(globalThis.devicePixelRatio||1));
      if(cw!==w||ch!==h||r!==ratio){w=cw;h=ch;ratio=r;el.width=w*r;el.height=h*r;whole=true;}
      if(!whole&&now-last<FLICKER)return;
      last=now;
      if(w&&h){c.setTransform(1,0,0,1,0,0);c.imageSmoothingEnabled=false;drawBackdrop(c,w*r,h*r,{theme,time:still?0:now/1000,px:2*r,torchesOnly:!whole});whole=false;}
    };
    id=requestAnimationFrame(draw);
    const ro=new ResizeObserver(()=>{if(still)requestAnimationFrame(draw);});
    ro.observe(el);
    return ()=>{cancelAnimationFrame(id);ro.disconnect();};
  },[seed,fixed,cover]);
  return <canvas ref={canvas} className={className} aria-hidden="true"/>;
}
