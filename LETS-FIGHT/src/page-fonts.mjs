import {embeddedFontBytes,fontFaceOptions,fontListFits} from "./page-font-format.mjs";

// Source names are kept as local font-family choices. Embedded fonts receive
// per-scene names so two editions cannot override each other's faces.
const registrations=new WeakMap();
let nextEdition=0;
const generic=new Set(["serif","sans-serif","monospace","system-ui","ui-serif","ui-sans-serif","ui-monospace","cursive","fantasy"]);
const localName=v=>typeof v==="string"&&v.length<=64&&v===v.trim()&&/^[A-Za-z0-9-][A-Za-z0-9 -]*$/.test(v);
const noFaces={aliases:new Map(),records:[]};
function editionFonts(scene){
  if(!Array.isArray(scene?.fonts)||!scene.fonts.length)return noFaces;
  if(registrations.has(scene))return registrations.get(scene);
  const prefix="PlayfieldEmbedded"+(++nextEdition)+"Face",aliases=new Map(),records=[];
  if(!fontListFits(scene.fonts,true))return noFaces;
  for(const f of scene.fonts){
    const bytes=embeddedFontBytes(f);
    if(!bytes)continue;
    const name=f.family.toLowerCase();
    if(!aliases.has(name))aliases.set(name,prefix+aliases.size);
    records.push({alias:aliases.get(name),face:f,bytes});
  }
  const result={aliases,records};
  registrations.set(scene,result);
  return result;
}

export function sceneFontStack(scene,node){
  const {aliases}=editionFonts(scene);
  const original=Array.isArray(node.fontStack)?node.fontStack.slice(0,6):[];
  const fallback=typeof node.family==="string"?node.family.split(",").map(f=>f.trim().replace(/^['"]|['"]$/g,"")):[];
  const result=[];
  for(const name of [...original,...fallback]){
    if(!localName(name))continue;
    const lower=name.toLowerCase(),alias=aliases.get(lower);
    if(alias&&!result.includes(alias))result.push(alias);
    const local=generic.has(lower)?lower:'"'+name+'"';
    if(!result.includes(local))result.push(local);
  }
  if(!result.some(name=>generic.has(name))){
    const first=([...original,...fallback].find(localName)||"").toLowerCase();
    result.push(/georgia|times/.test(first)?"serif":/courier|menlo|monaco|consolas/.test(first)?"monospace":"sans-serif");
  }
  return result.join(", ");
}

export async function loadDocumentFonts(doc,faces,{timeoutMs=4000}={}){
  if(!faces?.length || !fontListFits(faces) || !doc.defaultView?.FontFace || !doc.fonts)return [];
  // Finish with the faces already decoded at the deadline. A late load must
  // never change geometry after the map and its fallback fonts are frozen.
  const decoded=new Array(faces.length);
  let timer;
  const deadline=new Promise(resolve=>{timer=setTimeout(resolve,timeoutMs);});
  try{
    const loads=faces.map(async(face,index)=>{
      try{
        const bytes=embeddedFontBytes(face);
        if(!bytes)return;
        const font=new doc.defaultView.FontFace(face.family,bytes,fontFaceOptions(face));
        await font.load();
        decoded[index]=font;
      }catch{ /* Leave unsupported faces out of the scene's font stack. */ }
    });
    await Promise.race([Promise.all(loads),deadline]);
    const facesUsed=[];
    for(let i=0;i<decoded.length;i++){
      if(!decoded[i])continue;
      doc.fonts.add(decoded[i]);
      facesUsed.push(faces[i]);
    }
    await Promise.race([doc.fonts.ready,deadline]);
    return facesUsed;
  }finally{clearTimeout(timer);}
}

export function mountSceneFonts(scene,doc){
  const Face=doc.defaultView?.FontFace,active=[];
  if(Face&&doc.fonts)for(const {alias,face,bytes} of editionFonts(scene).records){
    try{
      const font=new Face(alias,bytes,{...fontFaceOptions(face),display:"swap"});
      doc.fonts.add(font);active.push(font);
      font.load().catch(()=>{ /* The remaining source family stack still paints. */ });
    }catch{ /* A malformed embedded face is ignored. */ }
  }
  return ()=>{for(const font of active)doc.fonts.delete(font);};
}
