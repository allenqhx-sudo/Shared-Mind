import {WIDTH} from "../game/arena.mjs";

// macOS Safari uses a single alpha image for the complete page cut. The ink
// and its paper backing then pass through the same WebKit image mask.
export function usesSafariPaperAlpha(userAgent){
  return /Macintosh/.test(userAgent)&&/Version\/[\d.]+.*Safari\//.test(userAgent)&&
    !/Chrom(?:e|ium)\/|Edg\/|OPR\//.test(userAgent);
}

// The bitmap is reused for dense overlaps on other browsers as well. It contains actual transparency and is
// independent of the document URL. Cap the bitmap area on unusually tall views.
function drawAlpha(doc,height,cuts){
  const canvas=doc.createElement("canvas");
  const ratio=Math.min(1,Math.sqrt(2_000_000/(WIDTH*height)),4096/height);
  canvas.width=Math.max(1,Math.round(WIDTH*ratio));
  canvas.height=Math.max(1,Math.round(height*ratio));
  const ctx=canvas.getContext("2d");
  if(!ctx)throw Error("The terrain could not be drawn.");
  ctx.scale(canvas.width/WIDTH,canvas.height/height);
  ctx.fillStyle="#fff";
  ctx.fillRect(0,0,WIDTH,height);
  ctx.globalCompositeOperation="destination-out";
  for(const cut of cuts){
    if(cut.points){
      ctx.beginPath();
      cut.points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
      ctx.closePath();ctx.fill();
    }else ctx.fillRect(cut.left,cut.top,cut.right-cut.left,cut.bottom-cut.top);
  }
  return canvas;
}

// Kept for consumers that explicitly request synchronous output.
export function alphaMask(doc,height,cuts){
  const canvas=drawAlpha(doc,height,cuts);
  try{return 'url("'+canvas.toDataURL("image/png")+'")';}
  finally{canvas.width=canvas.height=1;}
}

async function encodeAlpha(doc,height,cuts){
  const canvas=drawAlpha(doc,height,cuts);
  let png;
  try{
    png=await new Promise((resolve,reject)=>canvas.toBlob(blob=>{
      if(blob)resolve(blob);
      else reject(Error("The terrain image could not be encoded."));
    },"image/png"));
  }finally{canvas.width=canvas.height=1;}
  const data=await new Promise((resolve,reject)=>{
    const reader=new doc.defaultView.FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(png);
  });
  // Keep the previous mask on screen while WebKit decodes the replacement.
  const image=doc.createElement("img");
  if(typeof image.decode==="function"){
    image.src=data;
    await image.decode();
  }else await new Promise((resolve,reject)=>{
    image.onload=resolve;
    image.onerror=()=>reject(Error("The terrain image could not be loaded."));
    image.src=data;
  });
  return 'url("'+data+'")';
}

// A single scheduled draw coalesces bursts of updates. If a new snapshot
// arrives during encoding, render only its latest geometry after this one.
export function createPaperMask(el,encode=encodeAlpha){
  const cache=new Map();
  let target=null,shown=null,timer=null,working=false,disposed=false;

  function apply(image,origin,height){
    const offset=origin-(target?.top??origin);
    const realign=image&&(offset!==0||height!==target.height);
    let size="",position="",layers=image;
    if(realign){
      // Keep the old holes fixed in world coordinates as the overscan band
      // moves. Fill only the area OUTSIDE the previous bitmap with opaque paper.
      const begin=Math.max(0,Math.min(target.height,offset));
      const end=Math.max(0,Math.min(target.height,offset+height));
      layers+=',linear-gradient(to bottom,#fff '+begin+'px,transparent '+begin+'px,transparent '+end+'px,#fff '+end+'px)';
      size='100% '+height+'px,100% 100%';
      position='0 '+offset+'px,0 0';
    }
    for(const [prop,value] of [["mask-size",size],["mask-position",position],["mask-image",layers]]){
      el.style.setProperty(prop,value);
      el.style.setProperty("-webkit-"+prop,value);
    }
  }

  function show(image){
    shown={image,top:target.top,height:target.height};
    apply(image,shown.top,shown.height);
  }

  async function draw(){
    timer=null;
    const job=target;
    if(!job||disposed||cache.has(job.key))return;
    working=true;
    try{
      const image=await encode(el.ownerDocument,job.height,job.cuts);
      if(disposed)return;
      if(cache.size>=4)cache.delete(cache.keys().next().value);
      cache.set(job.key,image);
      if(target?.key===job.key)show(image);
    }catch(error){
      // A transient canvas failure must not remove a working mask.
      if(!disposed&&target?.key===job.key)console.warn("Could not draw the paper mask.",error);
    }finally{
      working=false;
      if(!disposed&&target&&target.key!==job.key&&!cache.has(target.key))schedule();
    }
  }
  function schedule(){
    if(!working&&timer===null)timer=setTimeout(draw,0);
  }

  return {
    update(key,top,height,cuts){
      if(disposed)return;
      const bandChanged=top!==target?.top||height!==target?.height;
      target=key?{key,top,height,cuts}:null;
      if(!target){
        if(timer!==null){clearTimeout(timer);timer=null;}
        if(shown){shown=null;apply("",0,0);}
        return;
      }
      const image=cache.get(key);
      if(image){show(image);return;}
      if(shown&&bandChanged)apply(shown.image,shown.top,shown.height);
      schedule();
    },
    dispose(){
      disposed=true;
      clearTimeout(timer);
      target=null;
      shown=null;
      cache.clear();
      apply("",0,0);
    }
  };
}
