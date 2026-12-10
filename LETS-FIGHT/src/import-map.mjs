import {selectPagePlatforms} from "./page-routes.mjs";
import {fullPageLimits} from "./room-scene.mjs";
import {freezeRoomPhotos} from "./room-photo-budget.mjs";

// Freeze the complete collision layout into the room identity. Built-in pages
// pass their captured primaries and scene through this same operation.
export async function finishDocumentMap(source,title,primaryTiles,scene,limits=fullPageLimits,photos) {
  const selected=selectPagePlatforms(primaryTiles,scene,limits);
  if(photos&&selected.scene.images.length){
    const metadata={id:"web-0000000000000000",source,title,tiles:selected.tiles,scene:{...selected.scene,images:[]}};
    const available=limits.maxBytes-new TextEncoder().encode(JSON.stringify(metadata)).length;
    await freezeRoomPhotos(selected.scene,photos.originals,photos.viewportWidth,available,photos.signal);
  }
  return sealDocumentMap(source,title,selected.tiles,selected.scene,limits);
}

// Both the measured HTML and rendered browser imports share the same wire
// format, byte budget and content hash for immutable multiplayer rooms.
export async function sealDocumentMap(source,title,tiles,scene,limits=fullPageLimits) {
  const map={id:"web-0000000000000000",source,title,tiles,scene};
  const bytes=new TextEncoder().encode(JSON.stringify(map));
  if(bytes.length>limits.maxBytes){
    const size=limits.maxBytes===fullPageLimits.maxBytes?"6 MiB":limits.maxBytes+" bytes";
    throw Error("This map exceeds "+size+" and cannot be shared. Choose a shorter page.");
  }
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  map.id="web-"+Array.from(new Uint8Array(digest).slice(0,8),b=>b.toString(16).padStart(2,"0")).join("");
  return map;
}
