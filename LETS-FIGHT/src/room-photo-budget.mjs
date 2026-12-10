import {embeddedRaster} from "./map-input.mjs";
import {boundedRasterSize,roomPhotoEdge,roomPhotoPixels,roomPhotoChars,roomPhotoTotalChars,roomPhotoTotalPixels} from "./map-raster.mjs";
import {encodeMeasuredPhoto} from "./page-raster.mjs";

// Reserve a usable first-pass image for every painted slot, including the
// bottom of the map, before allowing large artwork to use the spare budget.
function allowances(items,base,wanted,limit){
  const reserved=items.reduce((n,p)=>n+p[base],0);
  const extra=items.reduce((n,p)=>n+Math.max(0,p[wanted]-p[base]),0);
  const share=extra?Math.max(0,Math.min(1,(limit-reserved)/extra)):0;
  return items.map(p=>Math.floor(Math.min(p[wanted],p[base]+share*Math.max(0,p[wanted]-p[base]))));
}

export async function freezeRoomPhotos(scene,originals,viewportWidth,availableChars,signal){
  const used=new Map();
  for(const n of scene.nodes){
    if(n.kind!=="image")continue;
    let item=used.get(n.image);
    if(!item){
      const data=scene.images[n.image],original=originals.get(n.image);
      const raster=embeddedRaster(data);
      const size=raster&&boundedRasterSize(raster.bytes,raster.mime);
      if(!size)throw Error("A page image could not be saved to this room.");
      const pixels=size[0]*size[1];
      item={data,original,size,basePixels:pixels,baseChars:data.length,pixels,chars:data.length,scale:0};
      used.set(n.image,item);
    }
    if(!item.original)continue;
    const {width,height}=item.original;
    const sx=n.w/width,sy=n.h/height;
    const fit=n.fit==="contain"||n.fit==="scale-down"?Math.min(sx,sy):Math.max(sx,sy);
    // Captured node bounds are in the shared 1100-unit world. Restore the
    // actual CSS display size, with a little headroom for antialiasing/zoom.
    // Two source pixels per CSS pixel, so pictures stay sharp on 2x (Retina)
    // screens, as the page reader draws them; the room's pixel and byte budgets
    // below still bound the total.
    const density=2;
    const demand=n.fit==="none"?1:fit*viewportWidth/scene.width*density;
    item.scale=Math.max(item.scale,Math.min(1,demand,roomPhotoEdge/width,roomPhotoEdge/height,
      Math.sqrt(roomPhotoPixels/(width*height))));
  }
  const items=[...used.values()];
  for(const p of items){
    if(!p.original)continue;
    p.pixels=Math.max(1,Math.floor(p.original.width*p.scale))*Math.max(1,Math.floor(p.original.height*p.scale));
    p.chars=Math.min(roomPhotoChars,Math.max(6144,Math.ceil(p.pixels*.8)));
  }
  const pixels=allowances(items,"basePixels","pixels",roomPhotoTotalPixels);
  const charLimit=Math.min(availableChars-items.length*3,roomPhotoTotalChars);
  const budgets=allowances(items,"baseChars","chars",charLimit);
  // Very dense pages can use most of the 6 MiB on text, before pixels.
  // Reduce all adjustable photos together rather than losing the last ones.
  const fixed=items.reduce((n,p)=>n+(p.original?0:p.baseChars),0);
  const adjustable=items.reduce((n,p,i)=>n+(p.original?budgets[i]:0),0);
  const byteScale=adjustable?Math.max(0,Math.min(1,(charLimit-fixed)/adjustable)):1;
  const deadline=performance.now()+7500;
  const frozen=[],indices=new Map();
  for(const [id,p] of used){
    signal?.throwIfAborted();
    const i=indices.size;
    let data=p.data;
    if(p.original){
      const {width,height,source}=p.original;
      const ratio=Math.min(p.scale,Math.sqrt(pixels[i]/(width*height)));
      const w=Math.max(1,Math.floor(width*ratio)),h=Math.max(1,Math.floor(height*ratio));
      const maxChars=Math.floor(budgets[i]*byteScale);
      if(w!==p.size[0]||h!==p.size[1]||data.length>maxChars){
        const remaining=deadline-performance.now();
        const asset=remaining>0&&await encodeMeasuredPhoto(source,{width:w,height:h,maxChars},remaining,signal);
        if(asset)data=asset.data;
      }
    }
    let index=frozen.indexOf(data);
    if(index<0)index=frozen.push(data)-1;
    indices.set(id,index);
  }
  signal?.throwIfAborted();
  for(const n of scene.nodes)if(n.kind==="image")n.image=indices.get(n.image);
  scene.images=frozen;
}
