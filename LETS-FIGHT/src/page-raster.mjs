// Room photos: encode page pictures as small WebP (or JPEG) data URLs, and
// re-encode them later at the size the room actually displays them.
import {boundedRasterSize, pageImageBytes, roomPhotoEdge} from "./map-raster.mjs";
import {embeddedRaster} from "./map-input.mjs";
import {canvasVectorPNG} from "./page-vector-png.mjs";

const pageImage = {maxWidth: 640, maxHeight: 480, maxChars: 60 * 1024, encodings: [[1, .83], [1, .7], [.75, .77], [.5, .73]], transferLimit: pageImageBytes, timeout: 6500};

async function encodePixels(bitmap, canvas, format, quality, signal, preserveAlpha) {
  const context = canvas.getContext("2d");
  if (!context || signal.aborted) return;
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  // Preserve source alpha when WebP export is available.
  if (format === "image/webp") {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", quality));
    if (blob?.type === "image/webp") return blob;
    if (signal.aborted) return;
    if (preserveAlpha && blob?.type === "image/png") {
      const rgba=context.getImageData(0,0,canvas.width,canvas.height).data;
      for(let i=3;i<rgba.length;i+=4)if(rgba[i]<255)return blob;
    }
  }
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
}

async function encodeRaster(bytes, mime, profile, signal, fitRoomPhoto = false, target) {
  if (!(bytes instanceof Uint8Array) || bytes.length > profile.transferLimit || signal.aborted ||
      typeof createImageBitmap !== "function") return;
  const size = boundedRasterSize(bytes, mime);
  if (!size) return;
  const [rawWidth, rawHeight] = size;

  const bitmap = await createImageBitmap(new Blob([bytes], {type: mime}), {imageOrientation: "from-image"});
  try {
    // Use the decoded orientation for both the stored dimensions and the pixels.
    // A portrait JPEG can have a landscape SOF header and a 90-degree EXIF rotation.
    const {width, height} = bitmap;
    if (width !== rawWidth || height !== rawHeight) {
      if (width !== rawHeight || height !== rawWidth) return;
    }
    const scale = Math.min(1,(target?.width??profile.maxWidth)/width,(target?.height??profile.maxHeight)/height);
    const format = profile === pageImage ? "image/webp" : "image/jpeg";
    const canvas = document.createElement("canvas");
    // Wide banners and tall posters can use their original proportions without
    // increasing the room's decoded-pixel or wire budget. If the wider image
    // exceeds the byte cap, try the existing lower resolutions.
    const attempts=profile.encodings.map(([factor,quality])=>[scale*factor,quality]);
    if(fitRoomPhoto&&!target){
      const aspectScale=Math.min(1,1600/width,1600/height,Math.sqrt(640*480/(width*height)));
      if(aspectScale>scale)attempts.unshift([aspectScale,.83]);
    }
    if(target)attempts.push([scale*.35,.66],[scale*.25,.64]);
    for (const [ratio, quality] of attempts) {
      if (signal.aborted) return;
      const round = target||ratio > scale ? Math.floor : Math.round;
      canvas.width = Math.max(1, round(width * ratio));
      canvas.height = Math.max(1, round(height * ratio));
      const blob = await encodePixels(bitmap, canvas, format, quality, signal, format==="image/webp"&&mime!=="image/jpeg");
      if (signal.aborted || !blob || !["image/jpeg", "image/webp","image/png"].includes(blob.type) || !blob.size) return;
      const prefix = "data:" + blob.type + ";base64,";
      if (prefix.length + 4 * Math.ceil(blob.size / 3) > (target?.maxChars??profile.maxChars)) continue;
      // Only small, freshly encoded blobs reach the base64 conversion.
      const pixels = new Uint8Array(await blob.arrayBuffer());
      let binary="";
      for(let i=0;i<pixels.length;i+=8192)binary+=String.fromCharCode(...pixels.subarray(i,i+8192));
      let data=prefix+btoa(binary);
      if(blob.type==="image/png")data=canvasVectorPNG(data,{maxWidth:roomPhotoEdge,maxHeight:roomPhotoEdge,maxChars:target?.maxChars??profile.maxChars});
      if(data)return {data,width,height};
    }
  } finally { bitmap.close(); }
}

async function rasterDeadline(profile,read,milliseconds=profile.timeout,signal){
  if(signal?.aborted||milliseconds<=0)return;
  const controller=new AbortController();
  let stop,timer;
  const deadline=new Promise(resolve=>{
    stop=()=>{controller.abort();resolve(undefined);};
    signal?.addEventListener("abort",stop,{once:true});
    timer=setTimeout(stop,Math.min(profile.timeout,milliseconds));
  });
  try{return await Promise.race([read(controller.signal),deadline]);}
  catch{return undefined;}
  finally{clearTimeout(timer);signal?.removeEventListener("abort",stop);}
}

export function encodePageRaster(bytes, mime) {
  return rasterDeadline(pageImage, signal => encodeRaster(bytes, mime, pageImage, signal, true));
}

// The layout pass supplies an aspect-preserving, room-budgeted size. Reuse
// only source bytes that the original reader has already allowed and fetched.
export function encodeMeasuredPhoto(source,target,remaining,signal) {
  const raster=typeof source==="string"?embeddedRaster(source):source;
  if(!raster||!target)return;
  return rasterDeadline(pageImage, inner=>encodeRaster(raster.bytes,raster.mime,pageImage,inner,false,target),remaining,signal);
}
