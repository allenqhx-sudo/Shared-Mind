// Bounds apply before registering any font with the browser's native sanitizer.
export const fontFileLimits=Object.freeze({bytes:640*1024, dataChars:1024*1024, faces:6});
const sfntLimit=4*1024*1024, maxTables=128;
const sfnt=0x00010000, otto=0x4f54544f;
const maxURI=Math.ceil(fontFileLimits.bytes/3)*4+26;
const keys=new Set(["family","weight","weightMax","style","data","unicodeRange"]);
const familyName=name=>typeof name==="string" && name.length<=64 && name.trim()===name &&
  /^[A-Za-z0-9-][A-Za-z0-9 -]*$/.test(name);
const weight=value=>Number.isInteger(value) && value>=1 && value<=1000;

function unicodeRange(range) {
  if(typeof range!=="string" || !range.length || range.length>2048)return false;
  return range.split(",").every(item=>{
    const m=/^\s*U\+([0-9A-F?]{1,6})(?:-([0-9A-F]{1,6}))?\s*$/i.exec(item);
    if(!m || (m[1].includes("?") && (m[2] || !/^[a-f\d]*\?+$/i.test(m[1]))))return false;
    const start=parseInt(m[1].replace(/\?/g,"0"),16),end=parseInt(m[2] || m[1].replace(/\?/g,"F"),16);
    return end>=start && end<=0x10ffff;
  });
}

export function validFontDescriptor(face) {
  return !!face && familyName(face.family) && weight(face.weight) &&
    (face.weightMax===undefined || weight(face.weightMax) && face.weightMax>=face.weight) &&
    (face.style==="normal" || face.style==="italic") &&
    (face.unicodeRange===undefined || unicodeRange(face.unicodeRange));
}

function disjointRanges(ranges,start) {
  for(const [offset,length] of ranges.sort((a,b)=>a[0]-b[0])) {
    if(offset<start)return false;
    start=offset+length;
  }
  return true;
}

function tablesValid(view,count,woff) {
  const first=woff?44:12, stride=woff?20:16, min=first+count*stride;
  if(min>view.byteLength)return false;
  const tags=new Set(), ranges=[];
  let expanded=12+16*count;
  for(let i=0;i<count;i++){
    const pos=first+i*stride,tag=view.getUint32(pos),offset=view.getUint32(pos+(woff?4:8));
    const length=view.getUint32(pos+(woff?8:12)),original=woff?view.getUint32(pos+12):length;
    if(tags.has(tag) || length>original || (length===0 && original!==0) ||
        offset%4 || offset<min || offset+length>view.byteLength)return false;
    tags.add(tag);
    if(length)ranges.push([offset,length]);
    expanded+=Math.ceil(original/4)*4;
  }
  return (!woff || expanded===view.getUint32(16)) && expanded<=sfntLimit &&
    tags.has(0x68656164) && tags.has(0x636d6170) && tags.has(0x6d617870) && disjointRanges(ranges,min);
}

// Read the compact WOFF2 directory before trusting its advertised expanded
// length. The font parser in the browser still verifies and decodes the tables.
function woff2Valid(bytes,view,count) {
  let at=48,expanded=12+16*count,transformed=0;
  function uintBase128(){
    let value=0;
    for(let i=0;i<5 && at<bytes.length;i++){
      const n=bytes[at++];
      if((!i && n===128)||value>0x1ffffff)return NaN;
      value=value*128+(n&127);
      if(!(n&128))return value;
    }
    return NaN;
  }
  for(let i=0;i<count;i++){
    if(at>=bytes.length)return false;
    const flags=bytes[at++], index=flags&63, version=flags>>>6;
    let glyf=index===10, loca=index===11;
    if(index===63){
      if(at+4>bytes.length)return false;
      const tag=view.getUint32(at);at+=4;
      glyf=tag===0x676c7966;loca=tag===0x6c6f6361;
    }
    const original=uintBase128(), changed=(glyf||loca)?version!==3:version!==0;
    const stored=changed?uintBase128():original;
    if(!Number.isFinite(original)||!Number.isFinite(stored)||(loca && changed && stored!==0))return false;
    expanded+=Math.ceil(original/4)*4;
    transformed+=stored;
    if(expanded>sfntLimit||transformed>sfntLimit)return false;
  }
  const compressed=view.getUint32(20);
  return compressed>0 && at+compressed<=bytes.length;
}

export function validFontBytes(bytes,mime) {
  if(!(bytes instanceof Uint8Array) || bytes.length<48 || bytes.length>fontFileLimits.bytes)return false;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),signature=view.getUint32(0);
  if(mime==="font/ttf"){
    const count=view.getUint16(4);
    return signature===sfnt && count>0 && count<=maxTables && tablesValid(view,count,false);
  }
  if(!["font/woff2","font/woff"].includes(mime) || view.getUint32(8)!==bytes.length ||
      ![sfnt,otto].includes(view.getUint32(4)) || view.getUint16(14)!==0)return false;
  const woff=mime==="font/woff", count=view.getUint16(12), expanded=view.getUint32(16);
  if(count<1 || count>maxTables || expanded<12+16*count || expanded>sfntLimit ||
    signature!==(woff?0x774f4646:0x774f4632))return false;
  return woff?tablesValid(view,count,true):woff2Valid(bytes,view,count);
}

export function embeddedFontBytes(face) {
  if(!validFontDescriptor(face) || Object.keys(face).some(k=>!keys.has(k)) ||
     typeof face.data!=="string" || face.data.length>maxURI)return;
  const match=/^data:(font\/(?:woff2?|ttf));base64,([A-Za-z0-9+/]+={0,2})$/.exec(face.data);
  if(!match || match[2].length%4)return;
  const bytes=Uint8Array.from(atob(match[2]),ch=>ch.charCodeAt(0));
  if(validFontBytes(bytes,match[1]))return bytes;
}

export function fontFaceOptions(face) {
  return {weight:face.weightMax>face.weight ? face.weight+" "+face.weightMax : String(face.weight),
    style:face.style,...(face.unicodeRange ? {unicodeRange:face.unicodeRange} : {})};
}

// Old v2 room records admitted six simple WOFF2 data URLs of up to 256 KiB
// each. Keep that wire shape readable while new transfers use the 1 MiB cap.
export function fontListFits(faces,legacyRoom=false) {
  if(!Array.isArray(faces)||faces.length>fontFileLimits.faces ||
     faces.some(f=>!f||typeof f.data!=="string"||f.data.length>maxURI))return false;
  return faces.reduce((n,f)=>n+f.data.length,0)<=fontFileLimits.dataChars ||
    legacyRoom && faces.every(f=>f.weightMax===undefined && f.unicodeRange===undefined &&
      f.data.length<=256*1024 && f.data.startsWith("data:font/woff2;base64,"));
}
