import {useCallback,useLayoutEffect,useRef,useState,type RefObject} from "react";
import {CAMERA_BAND_HEIGHT} from "./page-viewport.mjs";

// Browser scrolling and the game camera share the same offset. Manual scrolling
// stays put until the player moves or explicitly returns to their character.
export function usePageCamera(root:RefObject<HTMLDivElement|null>,id:string|null,scale:number,width:number,height:number,documentHeight:number){
  const [top,setTop]=useState(0),[manual,setManual]=useState(false);
  const browsing=useRef(false),lastBand=useRef(0);
  const follow=useCallback(()=>{browsing.current=false;setManual(false);},[]);
  const browse=useCallback(()=>{if(id){browsing.current=true;setManual(true);}},[id]);
  const scrolled=useCallback(()=>{
    if(!id||!root.current)return;
    const band=CAMERA_BAND_HEIGHT*Math.floor(root.current.scrollTop/scale/CAMERA_BAND_HEIGHT);
    if(lastBand.current!==band){lastBand.current=band;setTop(band);}
  },[id,root,scale]);
  useLayoutEffect(()=>{
    follow();lastBand.current=0;setTop(0);
    if(root.current){root.current.scrollTop=0;root.current.scrollLeft=0;}
  },[id,root,follow]);
  const sample=useCallback((actor?:{x:number;y:number})=>{
    const el=root.current;
    if(!el||!id)return {x:0,y:0,width,height};
    let x=el.scrollLeft/scale,y=el.scrollTop/scale;
    if(actor&&!browsing.current){
      const dx=actor.x>x+width*.68?actor.x-x-width*.68:Math.min(0,actor.x-x-width*.32);
      const dy=actor.y>y+height*.70?actor.y-y-height*.70:Math.min(0,actor.y-y-height*.30);
      const tx=Math.max(0,Math.min(1100-width,x+dx)),ty=Math.max(0,Math.min(documentHeight-height,y+dy));
      if(Math.abs(tx-x)*scale>=.5)el.scrollLeft=tx*scale;
      if(Math.abs(ty-y)*scale>=.5)el.scrollTop=ty*scale;
      x=el.scrollLeft/scale;y=el.scrollTop/scale;
    }
    scrolled();
    return {x,y,width,height};
  },[root,id,scale,width,height,documentHeight,scrolled]);
  return {top,manual,browse,follow,scrolled,sample};
}
