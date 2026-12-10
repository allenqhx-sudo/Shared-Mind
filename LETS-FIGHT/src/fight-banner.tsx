import {useEffect,useRef} from "react";
import {renderFightFrame,prepareArt,frameSize,bannerScale,lineRuns,SLAM} from "./fight-banner.mjs";
import {BANNERS,FIGHT_LINES,FIGHT_BODY} from "./fight-art.mjs";
import {play} from "./sound.mjs";

type Art=ReturnType<typeof prepareArt>;
export type BannerKind=keyof typeof BANNERS;
const artLoad=new Map<BannerKind,Promise<Art>>();
function pixels(src:string){
  return new Promise<{w:number;h:number;data:Uint8ClampedArray}>((done,fail)=>{
    const img=new Image();
    img.onload=()=>{
      const c=document.createElement("canvas");c.width=img.width;c.height=img.height;
      const x=c.getContext("2d",{willReadFrequently:true});
      if(!x){fail(Error("no canvas"));return;}
      x.drawImage(img,0,0);
      done({w:img.width,h:img.height,data:x.getImageData(0,0,img.width,img.height).data});
    };
    img.onerror=()=>fail(Error("FIGHT! art did not load"));
    img.src=src;
  });
}
function loadArt(kind:BannerKind){
  if(!artLoad.has(kind))artLoad.set(kind,Promise.all([pixels(BANNERS[kind].art),pixels(BANNERS[kind].flame)])
    .then(([band,flame])=>prepareArt(band.w,band.h,band.data,flame.data)));
  return artLoad.get(kind)!;
}

// A banner (FIGHT!, KNOCK OFF or K.O.) over the whole screen, in big square pixels;
// it removes itself when it has burned away.
export function FightBanner({kind="fight",onDone}:{kind?:BannerKind;onDone:()=>void}){
  const ref=useRef<HTMLCanvasElement>(null),done=useRef(onDone);
  useEffect(()=>{done.current=onDone;},[onDone]);
  useEffect(()=>{
    const canvas=ref.current,c=canvas?.getContext("2d");
    if(!canvas||!c){done.current();return;}
    let raf=0,alive=true;
    const fit=()=>{
      const dpr=Math.min(2,window.devicePixelRatio||1);
      canvas.width=Math.round(window.innerWidth*dpr);canvas.height=Math.round(window.innerHeight*dpr);
    };
    fit();addEventListener("resize",fit);
    loadArt(kind).then(art=>{
      if(!alive)return;
      const {w,h}=frameSize(art),small=document.createElement("canvas");
      small.width=w;small.height=h;
      const sc=small.getContext("2d");
      if(!sc){done.current();return;}
      const image=sc.createImageData(w,h),start=performance.now();
      let slammed=false;
      const frame=(now:number)=>{
        if(!alive)return;
        const t=now-start;
        c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,canvas.width,canvas.height);
        const at=renderFightFrame(image.data,art,t);
        if(!at){done.current();return;}
        if(!slammed&&t>=SLAM){slammed=true;play("blast",.8);if(kind==="fight")play("go");}
        sc.putImageData(image,0,0);
        // the banner itself spans about the middle two thirds of the screen (and never more than 80% of its height);
        // big pixels are rounded to whole screen pixels once they are four or more wide
        const fit=Math.min(canvas.width*2/3/(FIGHT_BODY.x1-FIGHT_BODY.x0+1),canvas.height*.8/h),unit=fit>=4?Math.round(fit):fit;
        const k=unit*bannerScale(t),dw=Math.round(w*k),dh=Math.round(h*k);
        const x0=Math.round((canvas.width-dw)/2),y0=Math.round((canvas.height-dh)/2-canvas.height*.04);
        c.imageSmoothingEnabled=false;
        // the lines at both ends, carried on to the edges of the screen in the same big pixels
        c.fillStyle=FIGHT_LINES.color;
        for(const [fx,fy,n] of lineRuns(FIGHT_LINES,art,at,Math.floor(-x0/k)-1,Math.ceil((canvas.width-x0)/k)+1))
          c.fillRect(Math.floor(x0+fx*k),Math.floor(y0+fy*k),Math.ceil(k),Math.ceil(n*k));
        c.drawImage(small,x0,y0,dw,dh);
        raf=requestAnimationFrame(frame);
      };
      raf=requestAnimationFrame(frame);
    }).catch(()=>done.current());
    return ()=>{alive=false;cancelAnimationFrame(raf);removeEventListener("resize",fit);};
  },[]);
  return <>
    <canvas ref={ref} className="fight-banner" aria-hidden="true"/>
    <span className="sr-only" role="status">{BANNERS[kind].label}</span>
  </>;
}
