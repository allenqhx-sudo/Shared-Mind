const pngCRC=Uint32Array.from({length:256},(_,n)=>{
  let c=n;
  for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);
  return c>>>0;
});
// Safari's transparent canvas export can be PNG. Accept only bounded, static
// truecolor+alpha PNGs; verify chunk boundaries, ordering and checksums.
export function vectorPNGSize(binary,maxWidth=640,maxHeight=480){
  if(!binary.startsWith("\x89PNG\r\n\x1a\n")||binary.length<57)return;
  const byte=i=>binary.charCodeAt(i);
  const u32=i=>(byte(i)*0x1000000+(byte(i+1)<<16)+(byte(i+2)<<8)+byte(i+3))>>>0;
  let size=null,compressed=0,endedData=false;
  for(let i=8;i+12<=binary.length;){
    const n=u32(i),name=binary.slice(i+4,i+8),start=i+8,end=start+n;
    if(end+4>binary.length)return;
    let crc=0xffffffff;
    for(let j=i+4;j<end;j++)crc=pngCRC[(crc^byte(j))&255]^(crc>>>8);
    if((~crc>>>0)!==u32(end))return;
    if(i===8){
      if(name!=="IHDR"||n!==13)return;
      const width=u32(start),height=u32(start+4);
      if(!width||width>maxWidth||!height||height>maxHeight||byte(start+8)!==8||byte(start+9)!==6||
        byte(start+10)!==0||byte(start+11)!==0||byte(start+12)!==0)return;
      size=[width,height];
    }else if(name==="IDAT"){
      if(endedData)return;
      compressed+=n;
    }else if(name==="IEND"){
      if(n===0&&end+4===binary.length&&compressed>=6)return size;
      return;
    }else{
      // Browser canvases may emit color space / resolution metadata. Text,
      // embedded profiles, unknown critical chunks and APNG are not needed.
      if(!({sRGB:1,gAMA:4,cHRM:32,pHYs:9}[name]===n))return;
      if(compressed)endedData=true;
    }
    i=end+4;
  }
}

// Some native canvas encoders add color-profile or diagnostic metadata. This
// path receives only a PNG created from our sRGB canvas. Keep the image data
// and its critical headers, then run the same validation used for room reads.
export function canvasVectorPNG(uri,{maxWidth=640,maxHeight=480,maxChars=61440}={}){
  const prefix="data:image/png;base64,";
  if(!uri.startsWith(prefix)||uri.length>2*1024*1024)return;
  const original=atob(uri.slice(prefix.length));
  let clean=original.slice(0,8),i=8;
  while(i+12<=original.length){
    const n=original.charCodeAt(i)*0x1000000+original.charCodeAt(i+1)*65536+
      original.charCodeAt(i+2)*256+original.charCodeAt(i+3);
    const type=original.slice(i+4,i+8),end=i+12+n;
    if(end>original.length||["acTL","fcTL","fdAT"].includes(type))return;
    if(["IHDR","IDAT","IEND"].includes(type))clean+=original.slice(i,end);
    i=end;
  }
  if(i!==original.length||prefix.length+4*Math.ceil(clean.length/3)>maxChars||!vectorPNGSize(clean,maxWidth,maxHeight))return;
  const data=prefix+btoa(clean);
  if(data.length<=maxChars)return data;
}
