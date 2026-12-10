import {memo} from "react";
import {PageWorld,PaperCut,pageWindow,type PageScene} from "./page-world";
import {HEIGHT,tiles} from "../game/arena.mjs";

export type Crater={x:number;y:number;r:number;kind?:"line"|"fan";x2?:number;a0?:number;a1?:number};
export type WebTile={id:string;x:number;y:number;w:number;h:number;title:string;art:string;section?:string;body?:string;image?:string;background?:string;color?:string;borderColor?:string;fixed?:boolean};
export type WebMap={id:string;title:string;source:string;tiles:WebTile[];scene?:PageScene};
const safeColor=(color?:string)=>color&&/^#[0-9a-f]{6}$/i.test(color)?color:undefined;
const emptyCraters:Crater[]=[];
const noBroken:string[]=[];
const noDamage:number[]=[];
export function sameGlyphDamage(a:number[]=noDamage,b:number[]=noDamage){
  return a===b || a.length===b.length&&a.every((id,i)=>id===b[i]);
}

export function sameCraters(a:Crater[]=emptyCraters,b:Crater[]=emptyCraters){
  return a===b || (a.length===b.length && a.every((v,i)=>v.x===b[i].x&&v.y===b[i].y&&v.r===b[i].r&&v.kind===b[i].kind&&v.x2===b[i].x2&&v.a0===b[i].a0&&v.a1===b[i].a1));
}

function Tile({tile:t}:{tile:WebTile}){
  if(t.art==="web"){
    const thumbnail=t.image&&/^data:image\/(?:webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(t.image)?t.image:undefined;
    const style={left:t.x,top:t.y,width:t.w,height:t.h,backgroundColor:safeColor(t.background),color:safeColor(t.color),borderColor:safeColor(t.borderColor)};
    return <article data-platform={t.id} className={"tile web"+(t.h<51?" shallow":"")} style={style}>
      {thumbnail&&<img className="web-photo" src={thumbnail} alt=""/>}
      <div className="web-copy"><b>{t.title}</b>{t.body&&<p>{t.body}</p>}</div>
    </article>;
  }
  return <article data-platform={t.id} className={"tile "+t.art}
    style={{left:t.x,top:t.y,width:t.w,height:t.h}}>
    {t.art==="mast"?<><small>★　PLAYFIELD PRESS　★</small><b>{t.title}</b></>
      :t.fixed?<><span>▰</span> {t.title} <span>▰</span></>
      :<><div className="miniArt" aria-hidden="true">{t.art==="wire"?"◉":t.art==="metro"?"▥":"✳"}</div>
          <div><small>{t.section} / FEATURE</small><b>{t.title}</b></div></>}
  </article>;
}

type Props={damagedGlyphs?:number[];craters?:Crater[];broken?:string[];map?:WebMap;cameraY?:number;viewHeight?:number};
export const Platforms=memo(function Platforms({damagedGlyphs=noDamage,craters=emptyCraters,broken=noBroken,map,cameraY,viewHeight}:Props){
  if(map?.scene&&(map.scene.version===1||map.scene.version===2))return <PageWorld damagedGlyphs={damagedGlyphs} scene={map.scene} tiles={map.tiles} craters={craters} broken={broken} cameraY={cameraY} viewHeight={viewHeight}/>;
  const all=map?.tiles??tiles;
  const visible=all.filter(tile=>!broken.includes(tile.id));
  return <div className="paper-layer">
    <PaperCut height={HEIGHT} holes={craters}>
      {visible.filter(t=>!t.fixed).map(t=><Tile key={t.id} tile={t}/>)}
      {visible.filter(t=>t.fixed).map(t=><Tile key={t.id} tile={t}/>)}
    </PaperCut>
  </div>;
},(a,b)=>{
  if(a.map!==b.map||!sameGlyphDamage(a.damagedGlyphs,b.damagedGlyphs)||!sameCraters(a.craters,b.craters)||(a.broken||noBroken).join("|")!==(b.broken||noBroken).join("|"))return false;
  const scene=a.map?.scene;
  if(scene?.version!==2||a.cameraY===b.cameraY&&a.viewHeight===b.viewHeight)return true;
  const before=pageWindow(scene,a.cameraY,a.viewHeight),after=pageWindow(scene,b.cameraY,b.viewHeight);
  return before.top===after.top&&before.bottom===after.bottom;
});
