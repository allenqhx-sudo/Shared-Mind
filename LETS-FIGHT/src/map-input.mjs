import {pageImageBytes} from "./map-raster.mjs";

// This reserved origin identifies a user's local document without publishing
// a path, file name, original service URL or a content hash of the raw HTML.
export const LOCAL_HTML_SOURCE="https://local-file.invalid/document";
export const LOCAL_HTML_MAX_BYTES=8*1024*1024;
export const SAFARI_ARCHIVE_MAX_BYTES=32*1024*1024;

export function localDocumentKind(file){
  const ext=typeof file?.name==="string"&&/\.(html?|webarchive)$/i.exec(file.name);
  if(!ext||typeof file.arrayBuffer!=="function")throw Error("Choose an HTML file (.html or .htm) or a Safari web archive (.webarchive).");
  if(!Number.isSafeInteger(file.size)||file.size<1)throw Error("This file is empty.");
  if(ext[1].toLowerCase()==="webarchive"){
    if(file.size>SAFARI_ARCHIVE_MAX_BYTES)throw Error("This Safari web archive exceeds 32 MiB. Choose a smaller archive.");
    return "archive";
  }
  if(file.size>LOCAL_HTML_MAX_BYTES)throw Error("This HTML file exceeds 8 MiB. Choose a smaller file.");
  return "html";
}

export async function readLocalHTML(file){
  if(localDocumentKind(file)!=="html")throw Error("Choose an HTML file.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes.length!==file.size||bytes.length>LOCAL_HTML_MAX_BYTES)throw Error("The file could not be read in full.");
  let encoding="utf-8";
  if(bytes[0]===255&&bytes[1]===254)encoding="utf-16le";
  else if(bytes[0]===254&&bytes[1]===255)encoding="utf-16be";
  else if(!(bytes[0]===239&&bytes[1]===187&&bytes[2]===191)){
    const head=new TextDecoder("latin1").decode(bytes.subarray(0,1024));
    const charset=/<meta\s[^>]*?\bcharset\s*=\s*["']?([\w-]{2,24})/i.exec(head);
    if(charset)encoding=charset[1];
  }
  let html;
  try{html=new TextDecoder(encoding).decode(bytes);}
  catch{throw Error("Your browser cannot read this text encoding. Save the page as UTF-8 HTML and import it again.");}
  if(html.includes("\0")||!/<(?:!doctype\s+html\b|[a-z][\w:-]*[\s/>])/i.test(html))
    throw Error("No HTML was found in this file. Save the page as an HTML file or a Safari web archive.");
  return {html,styles:""};
}

const dataHeader=/^data:(image\/(?:png|jpeg|webp));base64,/i;
export function embeddedRaster(ref){
  if(typeof ref!=="string"||ref.length>pageImageBytes*1.42)return;
  const prefix=dataHeader.exec(ref);
  if(!prefix)return;
  const data=ref.slice(prefix[0].length).replace(/[\t\n\r ]/g,"");
  if(!data||data.length>4*Math.ceil(pageImageBytes/3)||!/^[a-zA-Z0-9+/]+={0,2}$/.test(data))return;
  try{
    const decoded=atob(data);
    if(decoded.length>pageImageBytes)return;
    return {mime:prefix[1].toLowerCase(),bytes:Uint8Array.from(decoded,c=>c.charCodeAt(0))};
  }catch{return;}
}

// Inspect only data URI attributes. External hrefs, a document base, and
// neighbour files are never consulted on the local import path.
export function embeddedImageCandidates(img,matches){
  const result=[];
  function add(url,density=1){
    if(result.length<3&&typeof url==="string"&&dataHeader.test(url)&&
      url.length<=pageImageBytes*1.42&&!result.some(c=>c.url===url))result.push({url,density});
  }
  function set(raw){
    if(!raw)return;
    const re=/(?:^|,)[\t\n\r ]*(data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*)(?:\s+([\d.]+)([wx]))?\s*(?=,|$)/gi;
    for(const m of raw.matchAll(re)){
      const density=m[3]==="x"?Number(m[2]):1;
      if(density>0&&density<=8)add(m[1],density);
      if(result.length===3)break;
    }
  }
  if(img.parentElement?.localName==="picture"){
    for(const s of img.parentElement.children){
      if(s===img)break;
      if(s.localName!=="source"||s.media&&!matches(s.media))continue;
      if(s.type&&!/^image\/(png|jpeg|webp)$/i.test(s.type))continue;
      set(s.getAttribute("srcset")||s.getAttribute("data-srcset"));
    }
  }
  set(img.getAttribute("srcset")||img.getAttribute("data-srcset"));
  for(const attr of ["src","data-src","data-original","data-lazy-src"])add(img.getAttribute(attr));
  return result;
}

const hiddenClass=/^(?:sr[-_]only|visually[-_]hidden|screen[-_]reader[-_](?:only|text)|screenreader[-_]only)$/i;
export function privateLocalElement(el){
  return el.hidden||el.hasAttribute("inert")||el.getAttribute("aria-hidden")?.trim().toLowerCase()==="true"||
    el.hasAttribute("data-private")||el.hasAttribute("data-sensitive")||
    [...el.classList].some(c=>hiddenClass.test(c))||el.localName==="input"&&el.type==="hidden";
}

export function redactLocalFields(root){
  // Scrub values while the original tree is inert, before content checks,
  // archive resource extraction or measuring. Leave control shapes intact.
  for(const el of root.querySelectorAll("*")){
    if(privateLocalElement(el)){el.remove();continue;}
    if(el.localName==="input"){
      el.removeAttribute("value");el.removeAttribute("checked");
    }
    if(["textarea","select"].includes(el.localName)||
       el.hasAttribute("contenteditable")&&el.getAttribute("contenteditable")?.toLowerCase()!=="false"||
       ["textbox","searchbox","combobox","listbox","spinbutton"].includes(el.getAttribute("role")?.toLowerCase())){
      el.replaceChildren();
    }
  }
}

// Drop CSS-clipped accessibility strings even if the measuring renderer only
// supports their enclosing layout. Keep blank space for redacted controls.
export function scrubLocalStyles(doc){
  const win=doc.defaultView,backgrounds=new WeakMap(),concealed=[],text=[];
  const solid=color=>color&&color!=="rgba(0, 0, 0, 0)"&&color!=="transparent";
  const html=win.getComputedStyle(doc.documentElement);
  backgrounds.set(doc.documentElement,solid(html.backgroundColor)?html.backgroundColor:"rgb(255, 255, 255)");
  for(const el of [doc.body,...doc.body.querySelectorAll("*")]){
    const css=win.getComputedStyle(el);
    const background=solid(css.backgroundColor)?css.backgroundColor:backgrounds.get(el.parentElement);
    backgrounds.set(el,background);
    if(css.clip&&css.clip!=="auto"||css.clipPath&&css.clipPath!=="none"||
      css.contentVisibility==="hidden"||/opacity\(0(?:%|\.0*)?\)/i.test(css.filter)){
      concealed.push(el);
    }else if(css.visibility==="hidden"||parseFloat(css.fontSize)<1||
      css.color===background&&css.textShadow==="none"||
      /^rgba\([^)]*,\s*0(?:\.0+)?\)$/.test(css.color)||css.webkitTextSecurity&&css.webkitTextSecurity!=="none"){
      for(const child of el.childNodes)if(child.nodeType===3)text.push(child);
    }
  }
  // Batch changes after reading styles. Opacity preserves the measured
  // document flow for content which was already concealed on the source page.
  for(const el of concealed)el.style.setProperty("opacity","0","important");
  for(const child of text)child.textContent="";
}

// A full frozen line may retain the original string behind overflow clipping.
// A local room should never receive that hidden suffix. Unreferenced images
// (including those completely clipped from the saved page) stay on the device.
export function localScene(scene,onImageUsed){
  const imageIds=new Map(),images=[],nodes=[];
  for(const n of scene.nodes){
    if(n.kind==="text"&&n.clip?.some(x=>x>0))continue;
    if(n.kind!=="image"){nodes.push(n);continue;}
    if(!imageIds.has(n.image)){
      onImageUsed?.(n.image,images.length);
      imageIds.set(n.image,images.length);
      images.push(scene.images[n.image]);
    }
    nodes.push({...n,image:imageIds.get(n.image)});
  }
  return {...scene,nodes,images};
}
