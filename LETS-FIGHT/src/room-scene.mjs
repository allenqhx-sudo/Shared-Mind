import {
  boundedRasterSize,roomPhotoChars,roomPhotoEdge,roomPhotoPixels,roomPhotoTotalChars,roomPhotoTotalPixels
} from "./map-raster.mjs";
import {validGradient,validShadows} from "./page-effects.mjs";
import {vectorPNGSize} from "./page-vector-png.mjs";
import {embeddedFontBytes,fontListFits} from "./page-font-format.mjs";

// Validate cold room metadata once before it can become a shared display list.
// The importer and room metadata reader share the same whole-document budget.
export const fullPageLimits=Object.freeze({
  minTiles:1,maxHeight:65535,maxNodes:20000,maxTiles:1024,maxImages:64,maxBytes:6*1024*1024
});
const tags=new Set("main section article div header footer aside nav figure figcaption h1 h2 h3 h4 h5 h6 p a span b i em strong small label blockquote ul ol li dl dt dd br hr img table thead tbody tr th td pre code time".split(" "));
const fonts=new Set(["serif","sans-serif","monospace","Arial","Georgia","Verdana","Tahoma","Times New Roman","Helvetica","Helvetica Neue","Courier New","system-ui"]);
const fits=new Set(["cover","contain","fill","none","scale-down"]);
const commonKeys=["kind","tag","x","y","w","h","tileId","relay"];
const keysByKind={
  box:new Set([...commonKeys,"bg","ink","shadows","gradient","border","radius","control","formGroup","marker","clip","alt","corners"]),
  text:new Set([...commonKeys,"text","color","size","family","weight","italic","underline","spacing","glyphs","baseline","dir","fontStack","shadow","clip","tileGlyphs"]),
  image:new Set([...commonKeys,"image","fit","position","alt","clip","corners","background"])
};
const sceneKeys=new Set(["version","width","height","contentWidth","scale","offsetX","offsetY","background","images","nodes","fonts"]);
const bad=()=>Error("Invalid room map. Import the page again.");
const bounded=(value,min,max)=>Number.isFinite(value)&&value>=min&&value<=max;
const color=value=>typeof value==="string"&&/^#[0-9a-f]{6}$/i.test(value);
const text=(value,max)=>typeof value==="string"&&value.length<=max;
function fields(value,allowed){
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!allowed.has(k)))throw bad();
}
// Room photos have been encoded by a canvas. A JPEG needs a complete frame
// and at least one scan, not just a plausible SOF unconnected to image data.
function completeJpeg(bytes){
  if(bytes[0]!==255||bytes[1]!==216)return false;
  let i=2,frame=false,scanned=false;
  while(i<bytes.length){
    if(bytes[i++]!==255)return false;
    while(bytes[i]===255)i++;
    const marker=bytes[i++];
    if(marker===0xd9)return scanned&&i===bytes.length;
    if(i+2>bytes.length)return false;
    const length=(bytes[i]<<8)+bytes[i+1],end=i+length;
    if(length<2||end>bytes.length)return false;
    if(marker>=0xc0&&marker<=0xc2){
      const components=bytes[i+7];
      if(frame||bytes[i+2]!==8||![1,3,4].includes(components)||length!==8+3*components)return false;
      frame=true;
    }else if(marker===0xda){
      const components=bytes[i+2];
      if(!frame||components<1||components>4||length!==6+2*components)return false;
      scanned=true;
      // Entropy-coded data escapes literal FF bytes and can carry restart markers.
      let next=end;
      while((next=bytes.indexOf(255,next))!==-1){
        let tag=next+1;
        while(bytes[tag]===255)tag++;
        if(bytes[tag]!==0&&!(bytes[tag]>=0xd0&&bytes[tag]<=0xd7))break;
        next=tag+1;
      }
      if(next<=end)return false;
      i=next;
      continue;
    }else if(!(marker===0xc4||marker===0xdb||marker===0xdd||marker===0xfe||marker>=0xe0&&marker<=0xef)){
      return false;
    }
    i=end;
  }
  return false;
}
function checkedImagePixels(uri,whole){
  if(!text(uri,whole?roomPhotoChars:60*1024)||!/^data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(uri))throw bad();
  const payload=uri.slice(uri.indexOf(",")+1);
  if(payload.length%4)throw bad();
  const binary=atob(payload);
  let size;
  if(uri.startsWith("data:image/png;")){
    size=whole&&vectorPNGSize(binary,roomPhotoEdge,roomPhotoEdge);
  }else{
    const bytes=new Uint8Array(binary.length);
    for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i);
    const jpeg=uri.startsWith("data:image/jpeg;");
    size=boundedRasterSize(bytes,jpeg?"image/jpeg":"image/webp");
    if(jpeg&&size&&!completeJpeg(bytes))throw bad();
  }
  if(!size)throw bad();
  const [w,h]=size;
  if(w>(whole?roomPhotoEdge:640)||h>(whole?roomPhotoEdge:480)||w*h>(whole?roomPhotoPixels:640*480))throw bad();
  return w*h;
}
// UTF-16 endpoints describe the graphemes measured by the importing browser.
// Word order can reverse within a bidi line, so only offsets in the text must increase.
function checkedGlyphs(run){
  const {text,glyphs,w}=run;
  if(!Array.isArray(glyphs)||glyphs.length>text.length*3||glyphs.length%3)throw bad();
  let last=0;
  for(let i=0;i<glyphs.length;i+=3){
    const end=glyphs[i],left=glyphs[i+1],right=glyphs[i+2];
    if(!Number.isInteger(end)||end<=last||end>text.length||
       !bounded(left,0,w+.1)||!bounded(right,left,w+.1))throw bad();
    // Reject splitting a valid UTF-16 surrogate pair across two glyphs.
    if(end<text.length&&text.charCodeAt(end-1)>=0xd800&&text.charCodeAt(end-1)<=0xdbff&&
       text.charCodeAt(end)>=0xdc00&&text.charCodeAt(end)<=0xdfff)throw bad();
    last=end;
  }
  if(last!==text.length)throw bad();
  return Object.freeze([...glyphs]);
}
const familyName=value=>text(value,64)&&/^[A-Za-z0-9-][A-Za-z0-9 -]*$/.test(value)&&value.trim()===value;
function checkedStack(stack){
  if(!Array.isArray(stack)||!bounded(stack.length,1,6)||!stack.every(familyName))throw bad();
  return Object.freeze([...stack]);
}
const markerKeys=new Set(["type","size","weight","lineHeight","color","fontStack"]);
function checkedMarker(marker){
  fields(marker,markerKeys);
  if(!["disc","circle","square"].includes(marker.type)||!bounded(marker.size,1,256)||
     !Number.isInteger(marker.weight)||!bounded(marker.weight,1,1000)||
     (marker.lineHeight!=="normal"&&!bounded(marker.lineHeight,1,1024))||!color(marker.color))throw bad();
  return Object.freeze({...marker,fontStack:checkedStack(marker.fontStack)});
}
function checkedFace(face){
  if(!embeddedFontBytes(face))throw bad();
  return Object.freeze({...face});
}
export function validClipInsets(clip,width,height){
  if(!Array.isArray(clip)||clip.length!==4)return false;
  const [top,right,bottom,left]=clip;
  return bounded(top,0,height)&&bounded(bottom,0,height)&&top+bottom<height&&
    bounded(left,0,width)&&bounded(right,0,width)&&left+right<width;
}
function checkedNode(node,tiles,imageCount,whole){
  const maxY=whole?fullPageLimits.maxHeight:16000;
  const allowed=node&&Object.hasOwn(keysByKind,node.kind)?keysByKind[node.kind]:null;
  if(!allowed)throw bad();
  fields(node,allowed);
  if(!tags.has(node.tag)||!bounded(node.x,-16000,16000)||!bounded(node.y,-maxY,maxY)||
     !bounded(node.w,0,16000)||!bounded(node.h,0,maxY)||(node.tileId!==undefined&&!tiles.has(node.tileId)))throw bad();
  if(node.relay!==undefined&&(!whole||node.relay!==true||!/^web-[1-9]\d*$/.test(node.tileId)))throw bad();
  const copy={...node};
  if(node.clip!==undefined){
    if(!whole||!validClipInsets(node.clip,node.w,node.h))throw bad();
    copy.clip=Object.freeze([...node.clip]);
  }
  if(node.corners!==undefined){
    if(!whole||node.kind==="box"&&node.tag!=="img"||!Array.isArray(node.corners)||node.corners.length!==8||
       !node.corners.every((v,i)=>bounded(v,0,(i%2?node.h:node.w)+.1)))throw bad();
    copy.corners=Object.freeze([...node.corners]);
  }
  if(node.kind==="box"){
    if(node.alt!==undefined&&(!whole||node.tag!=="img"||!text(node.alt,100)))throw bad();
    if(node.ink!==undefined&&(!whole||!node.bg||typeof node.ink!=="string"||!/^#[0-9a-f]{8}$/i.test(node.ink)))throw bad();
    if(node.gradient!==undefined){
      if(!whole||!validGradient(node.gradient))throw bad();
      copy.gradient=Object.freeze({angle:node.gradient.angle,stops:Object.freeze(node.gradient.stops.map(s=>Object.freeze([...s])))});
    }
    if(node.shadows!==undefined){
      if(!whole||!validShadows(node.shadows))throw bad();
      copy.shadows=Object.freeze(node.shadows.map(s=>Object.freeze([...s])));
    }
    if(node.control!==undefined&&(!whole||!["audio","button","field"].includes(node.control)))throw bad();
    if(node.formGroup!==undefined&&(!whole||!["field","button"].includes(node.control)||
       !Number.isInteger(node.formGroup)||!bounded(node.formGroup,1,fullPageLimits.maxNodes)))throw bad();
    if(node.marker!==undefined){
      if(!whole||node.tileId!==undefined||node.control!==undefined)throw bad();
      copy.marker=checkedMarker(node.marker);
    }
    if(node.bg!==undefined&&!color(node.bg)||node.radius!==undefined&&!bounded(node.radius,0,256))throw bad();
    if(node.border!==undefined){
      if(!Array.isArray(node.border)||node.border.length!==4)throw bad();
      copy.border=Object.freeze(node.border.map(edge=>{
        if(edge===null)return null;
        if(!Array.isArray(edge)||!bounded(edge[0],0,24)||!color(edge[1])||
           !(edge.length===2||whole&&edge.length===3&&typeof edge[2]==="string"&&/^#[0-9a-f]{8}$/i.test(edge[2])))throw bad();
        return Object.freeze([...edge]);
      }));
    }
  }else if(node.kind==="text"){
    const paintColor=v=>color(v)||whole&&typeof v==="string"&&/^#[0-9a-f]{8}$/i.test(v);
    if(!text(node.text,320)||!paintColor(node.color)||!bounded(node.size,whole?1:4,whole?256:120)||!fonts.has(node.family)||
       !Number.isInteger(node.weight)||!bounded(node.weight,whole?1:100,whole?1000:900)||
       node.italic!==undefined&&typeof node.italic!=="boolean"||node.underline!==undefined&&typeof node.underline!=="boolean"||
       node.spacing!==undefined&&!bounded(node.spacing,whole?-32:-4,whole?64:20))throw bad();
    if(node.dir!==undefined&&(!whole||node.dir!=="rtl"))throw bad();
    if(node.fontStack!==undefined){
      if(!whole)throw bad();
      copy.fontStack=checkedStack(node.fontStack);
    }
    if(node.shadow!==undefined){
      const v=node.shadow;
      if(!whole||!Array.isArray(v)||v.length!==4||!bounded(v[0],-64,64)||!bounded(v[1],-64,64)||
         !bounded(v[2],0,64)||!paintColor(v[3]))throw bad();
      copy.shadow=Object.freeze([...v]);
    }
    if(node.baseline!==undefined&&(!whole||!node.glyphs||!bounded(node.baseline,0,node.h)))throw bad();
    if(node.glyphs!==undefined){
      if(!whole)throw bad();
      copy.glyphs=checkedGlyphs(node);
    }
    if(node.relay||node.tileGlyphs!==undefined){
      const span=node.tileGlyphs,g=copy.glyphs;
      if(!node.relay||!g||!Array.isArray(span)||span.length!==2)throw bad();
      const [first,end]=span;
      if(!Number.isInteger(first)||!Number.isInteger(end)||first<0||end<=first||end>g.length/3)throw bad();
      const startOffset=first>0?g[first*3-3]:0;
      if(!node.text.slice(startOffset,g[end*3-3]).trim())throw bad();
      copy.tileGlyphs=Object.freeze([first,end]);
    }
  }else{
    if(node.background!==undefined&&(!whole||node.background!==true))throw bad();
    if(!Number.isInteger(node.image)||!bounded(node.image,0,imageCount-1)||!fits.has(node.fit)||!text(node.position,32)||
       !/^\d+(?:\.\d+)?% \d+(?:\.\d+)?%$/.test(node.position)||
       node.position.split(" ").some(p=>!bounded(parseFloat(p),0,100))||!text(node.alt,100))throw bad();
  }
  return Object.freeze(copy);
}
export function checkedScene(scene,tileIds){
  fields(scene,sceneKeys);
  const whole=scene.version===2;
  if(!whole&&scene.version!==1)throw bad();
  if(scene.contentWidth!==undefined&&(!whole||!Number.isInteger(scene.contentWidth)||!bounded(scene.contentWidth,1,1100)))throw bad();
  const maxY=whole?fullPageLimits.maxHeight:16000;
  if(scene.width!==1100||!Number.isInteger(scene.height)||!bounded(scene.height,whole?580:1,maxY)||
     !color(scene.background)||!Array.isArray(scene.nodes)||!bounded(scene.nodes.length,1,whole?fullPageLimits.maxNodes:1500)||
     !Array.isArray(scene.images)||scene.images.length>(whole?fullPageLimits.maxImages:6)||new Set(scene.images).size!==scene.images.length)throw bad();
  if(whole){
    if(scene.scale!==1||scene.offsetX!==0||scene.offsetY!==0)throw bad();
  }else if(!bounded(scene.scale,Number.EPSILON,4)||!bounded(scene.offsetX,-100000,100000)||!bounded(scene.offsetY,-100000,100000))throw bad();
  let totalChars=0,totalPixels=0;
  for(const uri of scene.images){
    if(typeof uri!=="string"||(totalChars+=uri.length)>roomPhotoTotalChars)throw bad();
    totalPixels+=checkedImagePixels(uri,whole);
    if(totalPixels>roomPhotoTotalPixels)throw bad();
  }
  const images=Object.freeze([...scene.images]);
  const nodes=Object.freeze(scene.nodes.map(n=>checkedNode(n,tileIds,images.length,whole)));
  if(scene.fonts!==undefined){
    if(!whole||!fontListFits(scene.fonts,true))throw bad();
    return Object.freeze({...scene,images,nodes,fonts:Object.freeze(scene.fonts.map(checkedFace))});
  }
  return Object.freeze({...scene,images,nodes});
}
