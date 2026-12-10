import {covered} from "./backdrop";
import {useEffect,useRef,useState,type Ref} from "react";
import {DAMAGE_LIMIT} from "../game/arena.mjs";
import {drawTopBar,topBarLayout,BAR_ROWS,BAR_H,HP_CELLS} from "../game/topbar-art.mjs";

type Props={
  playing:boolean;damage:number;lives:number;bombs:number;out:boolean;status:string;
  findMe:boolean;onFindMe:()=>void;onMenu:()=>void;menuRef?:Ref<HTMLButtonElement>;
};

// The bar across the top: health, lives and bombs on the left, the match status in
// the middle, MENU on the right. The art is one canvas; real buttons sit over the
// MENU and FIND ME art so keyboard, screen readers and clicks all work.
export function TopBar({playing,damage,lives,bombs,out,status,findMe,onFindMe,onMenu,menuRef}:Props){
  const canvas=useRef<HTMLCanvasElement>(null),[width,setWidth]=useState(0);
  const hp=Math.max(0,HP_CELLS-Math.round(Math.min(DAMAGE_LIMIT,Math.max(0,damage))*HP_CELLS/DAMAGE_LIMIT));
  const px=width>=760?2:1;
  const state=useRef({playing,hp,lives,bombs,out,status,findMe,lost:0,hitAt:-Infinity,lifeAt:-Infinity,hover:false,pressAt:-Infinity});
  {
    const s=state.current,now=performance.now();
    if(playing&&s.playing&&hp<s.hp){s.lost=s.hp-hp;s.hitAt=now;}
    if(playing&&s.playing&&lives<s.lives)s.lifeAt=now;
    Object.assign(s,{playing,hp,lives,bombs,out,status,findMe});
  }
  useEffect(()=>{
    const el=canvas.current?.parentElement;
    if(!el)return;
    const ro=new ResizeObserver(()=>setWidth(el.clientWidth));
    ro.observe(el);setWidth(el.clientWidth);
    return ()=>ro.disconnect();
  },[]);
  // Keep the page clear of the strip: the game's viewport starts below it.
  useEffect(()=>{
    const game=canvas.current?.closest<HTMLElement>(".game");
    if(!game||!width)return;
    game.style.setProperty("--bar-space",(BAR_H+2)*px+"px");   // the page starts right under the white edge
    return ()=>game.style.removeProperty("--bar-space");
  },[width,px]);
  useEffect(()=>{
    const el=canvas.current,c=el?.getContext("2d");
    if(!el||!c||!width)return;
    const still=globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const ratio=Math.max(1,Math.round(globalThis.devicePixelRatio||1)),height=BAR_ROWS*px;
    el.width=width*ratio;el.height=height*ratio;el.style.width=width+"px";el.style.height=height+"px";
    let id=0,last=-Infinity;
    const draw=(now:number)=>{
      id=requestAnimationFrame(draw);
      const s=state.current;
      // thirty frames a second is plenty for the idle motion; a hit or a press runs
      // at full speed; nothing is drawn while a full-screen menu covers the bar
      const busy=now-s.hitAt<700||now-s.pressAt<400||now-s.lifeAt<900;
      if(covered()||(!busy&&now-last<32))return;
      last=now;
      c.setTransform(ratio,0,0,ratio,0,0);c.clearRect(0,0,width,height);
      drawTopBar(c,width,{playing:s.playing,hp:s.hp,lives:s.lives,bombs:s.bombs,out:s.out||s.hp===0,lost:s.lost,status:s.status,findMe:s.findMe,
        time:still?null:now/1000,hitAge:still?Infinity:(now-s.hitAt)/1000,lifeAge:still?Infinity:(now-s.lifeAt)/1000,
        menuHover:s.hover,menuPressAge:still?Infinity:(now-s.pressAt)/1000},px);
    };
    id=requestAnimationFrame(draw);
    return ()=>cancelAnimationFrame(id);
  },[width,px]);
  const layout=topBarLayout(width||1,px,{findMe});
  const box=(r:{x:number;y:number;w:number;h:number})=>({left:r.x,top:r.y,width:r.w,height:r.h});
  const hover=(on:boolean)=>()=>{state.current.hover=on;};
  return <div className="top-bar">
    <canvas ref={canvas} aria-hidden="true"/>
    {playing&&<div className="sr-only" role="meter" aria-label="Health" aria-valuemin={0} aria-valuemax={HP_CELLS} aria-valuenow={hp}
      aria-valuetext={(out?"Knocked out. ":hp+" of "+HP_CELLS+" health. ")+lives+(lives===1?" life":" lives")+" left, "+bombs+(bombs===1?" bomb.":" bombs.")}/>}
    <span className="sr-only" role="status">{status}</span>
    {findMe&&layout.findMe&&<button className="top-bar-hit" style={box(layout.findMe)} onClick={onFindMe}>Find me</button>}
    <button className="top-bar-hit" style={box(layout.menu)} aria-label="Game menu" ref={menuRef}
      onPointerEnter={hover(true)} onPointerLeave={hover(false)} onFocus={hover(true)} onBlur={hover(false)}
      onClick={()=>{state.current.pressAt=performance.now();setTimeout(onMenu,160);}}>Menu</button>
  </div>;
}
