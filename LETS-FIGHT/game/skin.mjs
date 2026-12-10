export const SKIN_WIDTH=24;
export const SKIN_HEIGHT=34;
export const SKIN_INDEXES="0123456789abcdefghijklmnopqrstuv";

// The saved representation contains only local palette indices. Room records
// and canvas drawing never need to load an image or execute CSS from a profile.
export function normalizeSkin(value){
  if(!value||typeof value!=="object"||Array.isArray(value)||value.v!==1||!Array.isArray(value.palette)||value.palette.length<1||
     value.palette.length>SKIN_INDEXES.length||typeof value.pixels!=="string"||
     value.pixels.length!==SKIN_WIDTH*SKIN_HEIGHT)return null;
  const palette=[];
  for(const color of value.palette){
    if(typeof color!=="string"||color.length!==7||!/^#[0-9a-f]{6}$/i.test(color))return null;
    palette.push(color.toLowerCase());
  }
  let visible=false;
  for(const pixel of value.pixels){
    if(pixel===".")continue;
    const index=SKIN_INDEXES.indexOf(pixel);
    if(index<0||index>=palette.length)return null;
    visible=true;
  }
  return visible?{v:1,palette,pixels:value.pixels}:null;
}
