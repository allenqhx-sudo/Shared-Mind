import {useEffect,useId,useRef,useState} from "react";
import type {WebMap} from "./platforms";
import {pastedMapURL} from "./public-map-url.mjs";
import {SCRIPT_DEMO_URL} from "./script-demo.mjs";
import {LOCAL_HTML_SOURCE} from "./map-input.mjs";
import {DEFAULT_ROOM_ID,resolveRoomId} from "./default-edition.mjs";
import {Card,CardInput,CollageMenu,type Item} from "./collage-ui";

export const readRoomId=():string|null=>resolveRoomId(new URL(window.location.href).searchParams.get("room"));

export function readMapDraft(){
  const url=new URL(window.location.href);
  if(url.searchParams.has("room"))return "";
  const source=new URLSearchParams(url.hash.slice(1)).get("map");
  if(source&&source.length<=2048&&/^https?:\/\//i.test(source))return source;
  return url.searchParams.get("demo")==="1"?SCRIPT_DEMO_URL:"";
}

function roomLink(id:string|null){
  const url=new URL(window.location.href);
  url.searchParams.delete("import");
  url.searchParams.delete("demo");
  if(new URLSearchParams(url.hash.slice(1)).has("map"))url.hash="";
  if(id===null)url.searchParams.delete("room");
  else url.searchParams.set("room",resolveRoomId(id));
  return url;
}
export function setRoomInAddress(id:string|null){
  window.history.replaceState(null,"",roomLink(id));
}

function RebuildLink({map}:{map?:WebMap}){
  if(!map||map.scene?.version===2)return null;
  const url=roomLink(null);
  url.hash=new URLSearchParams({map:map.source}).toString();
  return <a className="cl-link" href={url.href} target="_blank" rel="noreferrer">Create a room with the full page</a>;
}
export type ImportWait={until?:number;code?:string;message?:string;count:number};
export function importAttemptResult(previous:Map<string,ImportWait>,address:string,failure?:{code?:string;message?:string;retryAfterSeconds?:number},receivedAt=Date.now()){
  if(!failure&&!previous.has(address))return previous;
  const next=new Map(previous);
  if(!failure)next.delete(address);
  else{
    const seconds=failure.retryAfterSeconds;
    const until=typeof seconds==="number"&&Number.isSafeInteger(seconds)&&seconds>=0?receivedAt+seconds*1000:undefined;
    next.set(address,{until,code:failure.code,message:failure.message?.trim().slice(0,300),count:(previous.get(address)?.count??0)+1});
  }
  return next;
}
export function importAddressKey(input:string){
  try{return pastedMapURL(input,false).href;}catch{return "";}
}
function limitedReader(code?:string){

  if(code==="source_rate_limited")return "This website is temporarily limiting requests";
  if(code==="reader_rate_limited")return "Page imports have reached the game’s request limit";
  return "Page imports are temporarily rate limited";
}
function waitDuration(seconds:number){
  if(seconds<60)return seconds+"s";
  const minutes=Math.floor(seconds%3600/60)+"m "+seconds%60+"s";
  if(seconds<3600)return minutes;
  const hours=Math.floor(seconds%86400/3600)+"h "+minutes;
  return seconds<86400?hours:Math.floor(seconds/86400)+"d "+hours;
}

type EntryProps={
  initialUrl:string;roomMap?:WebMap;roomId:string|null;
  busy:boolean;locked?:boolean;busyLabel:string;opening:"room"|"map"|"code"|null;
  focusUrl:boolean;error:string;waits?:ReadonlyMap<string,ImportWait>;onEdit:()=>void;
  onJoin:(source?:string|File)=>void;onPublic:()=>void;onCancelImport?:()=>void;onCode?:(code:string)=>void;px?:number;extra?:Item[];
};
export const LOCAL_PAGE="Play a local web page (the built-in bear page)";
export const OWN_PAGE="Choose your own web page file (an HTML file or Safari web archive)";
export function MapEntry({initialUrl,roomMap,roomId,busy,locked=false,busyLabel,opening,focusUrl,error,waits,onEdit,onJoin,onPublic,onCancelImport,onCode,px=2,extra=[]}:EntryProps){
  const [url,setUrl]=useState(initialUrl),[file,setFile]=useState<File|null>(null);
  const picker=useRef<HTMLInputElement>(null),urlInput=useRef<HTMLInputElement>(null),codeInput=useRef<HTMLInputElement>(null);
  const [code,setCode]=useState("");
  // a 5-digit room code: join the room it belongs to
  function joinCode(){
    const input=codeInput.current;
    if(!/^[1-9][0-9]{4}$/.test(code)){input?.setCustomValidity("Enter the 5-digit room code.");input?.reportValidity();input?.focus();return;}
    onCode?.(code);
  }
  const invited=roomId!==null&&resolveRoomId(roomId)!==DEFAULT_ROOM_ID;
  const disabled=busy||locked;
  const address=!file&&url?importAddressKey(url):"";
  const wait=address?waits?.get(address):undefined,until=wait?.until??0;
  const [clock,setClock]=useState(()=>Date.now()),waitId=useId();
  const showWait=!!wait&&opening!=="map"&&!error;
  const seconds=Math.max(0,Math.ceil((until-Math.max(clock,Date.now()))/1000));
  useEffect(()=>{
    if(!until)return;
    let timer:number;
    function tick(){
      window.clearTimeout(timer);
      const now=Date.now();
      setClock(now);
      if(now<until&&!document.hidden){
        // Align updates to this deadline, including the final partial second.
        const next=(until-now)%1000||1000;
        timer=window.setTimeout(tick,next);
      }
    }
    tick();
    document.addEventListener("visibilitychange",tick);
    return ()=>{window.clearTimeout(timer);document.removeEventListener("visibilitychange",tick);};
  },[until]);
  const roomLabel=opening==="room"?busyLabel||"Joining the room…":"Join this room";
  const bearLabel=opening==="room"?busyLabel||"Opening the map…":"Play a local web page";
  const playLabel=opening==="map"?busyLabel||"Creating room…":file?"Play this file":wait&&!seconds?"Retry this URL":address===SCRIPT_DEMO_URL?"Play demo":"Play this website";
  // The menu: joining comes first when invited; playing the address submits the form.
  const items:Item[]=[];
  items.push({key:"play",label:playLabel,cap:invited?13:16,type:"submit",disabled:disabled||seconds>0,describedBy:showWait?waitId:undefined,live:true});
  if(opening==="map"&&onCancelImport)items.push({key:"cancel",label:"Cancel import",cap:12,onPick:onCancelImport});
  // the bear page that ships with the game, then a page saved on your own computer
  if(!invited)items.push({key:"bear",label:bearLabel,name:LOCAL_PAGE,cap:12,disabled,live:true,onPick:()=>onJoin()});
  items.push({key:"file",label:file?"Choose another file":"Choose your own page",name:file?"Choose another web page file":OWN_PAGE,cap:12,disabled,onPick:()=>picker.current?.click()});
  if(onCode)items.push({key:"code",label:opening==="code"?busyLabel||"Finding the room…":"Join with code",name:"Join a room with its 5-digit code",cap:12,disabled,live:true,onPick:joinCode});
  if(invited)items.push({key:"lobby",label:"Back to public lobby",cap:12,disabled,onPick:onPublic});
  items.push(...extra);
  return <form className="map-entry cl-map" onSubmit={e=>{
    e.preventDefault();
    if(disabled||until>Date.now())return;
    if(file){onJoin(file);return;}
    const value=url.trim();
    if(value)onJoin(value);
    else {urlInput.current?.setCustomValidity("Enter a website address.");urlInput.current?.reportValidity();}
  }}>
    {invited&&<CollageMenu px={px} label="This room" items={[{key:"room",label:roomLabel,cap:18,disabled,live:true,onPick:()=>onJoin()}]}/>}
    <Card head="WEBSITE">
      {file?<div className="map-file-choice">
        <span title={file.name}>{file.name}</span>
        <button type="button" className="cl-link" disabled={disabled} onClick={()=>{setFile(null);onEdit();}}>Use a URL instead</button>
      </div>:<label><span className="sr-only">Website URL</span><CardInput inputRef={urlInput} autoFocus={focusUrl} type="text" inputMode="url" autoComplete="url" spellCheck={false}
        placeholder="Paste a public website URL" value={url} required maxLength={2048} disabled={disabled}
        onChange={e=>{e.currentTarget.setCustomValidity("");setUrl(e.target.value);onEdit();}}/></label>}
      {file&&<p className="cl-note">This file opens on your device. Everyone in the room can see the map.</p>}
      {showWait&&<div id={waitId}>
        <p className="cl-note">
          <span role="status">{seconds>0||wait.until===undefined?wait.message||limitedReader(wait.code)+".":"You can retry this URL now."}</span>
          {seconds>0&&<> Retry in <span role="timer" aria-live="off">{waitDuration(seconds)}</span>.</>}
          {wait.until===undefined&&" No retry time was provided. Try again later."}
        </p>
        {wait.count>=2&&<p className="cl-note">The retry was also rate limited. Save the page and import the file to play.</p>}
      </div>}
      {invited&&roomMap?.scene?.version!==2&&<p className="cl-note"><RebuildLink map={roomMap}/></p>}
      <input ref={picker} type="file" hidden accept=".html,.htm,.webarchive,text/html,application/x-webarchive" aria-label="Choose an HTML file or Safari web archive" disabled={disabled}
        onChange={e=>{const chosen=e.currentTarget.files?.[0];e.currentTarget.value="";if(chosen){setFile(chosen);onEdit();}}}/>
    </Card>
    {onCode&&<Card head="ROOM CODE">
      <label><span className="sr-only">Room code</span><CardInput inputRef={codeInput} type="text" inputMode="numeric" autoComplete="off" spellCheck={false}
        placeholder="Enter a 5-digit room code" value={code} maxLength={5} disabled={disabled}
        onChange={e=>{e.currentTarget.setCustomValidity("");setCode(e.target.value.replace(/\D/g,"").slice(0,5));onEdit();}}
        onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();joinCode();}}}/></label>
    </Card>}
    {error&&<p role="alert" className="cl-error">{error}</p>}
    <CollageMenu px={px} label="Where to play" items={items}/>
  </form>;
}

// What the game menu shows about the room: its invite link, the map's title and
// source address, and (for a map made from part of a page) a link to rebuild it.
export function roomInvite(map:WebMap,roomId:string){
  let rebuild:string|undefined;
  if(map.scene?.version!==2){const u=roomLink(null);u.hash=new URLSearchParams({map:map.source}).toString();rebuild=u.href;}
  return {url:roomLink(roomId).href,title:map.title,rebuild,
    href:map.source!==LOCAL_HTML_SOURCE&&/^https?:\/\//i.test(map.source)?map.source:undefined};
}
export function RoomInvite({map,roomId}:{map:WebMap;roomId:string}){
  const [copied,setCopied]=useState(false),[manual,setManual]=useState(false);
  const url=roomLink(roomId).href;
  async function copy(){
    try{await navigator.clipboard.writeText(url);setCopied(true);}
    catch{setManual(true);}
  }
  return <div className="room-invite">
    <p className="map-title">Map · {map.source!==LOCAL_HTML_SOURCE&&/^https?:\/\//i.test(map.source)?
      <a href={map.source} target="_blank" rel="noreferrer">{map.title}</a>:map.title}</p>
    <button className="secondary" onClick={copy}>{copied?"Invite link copied":"Copy invite link"}</button>
    <RebuildLink map={map}/>
    {manual&&<label>Invite link<input readOnly value={url} autoFocus onFocus={e=>e.currentTarget.select()}/></label>}
  </div>;
}
