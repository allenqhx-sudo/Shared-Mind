import {publicMapURL} from "./public-map-url.mjs";

import {getAuth,GoogleAuthProvider,signInWithPopup,signInWithEmailAndPassword,createUserWithEmailAndPassword,signOut,onAuthStateChanged} from "firebase/auth";
import {getDatabase,ref,get,set,remove,onValue,onDisconnect,runTransaction,serverTimestamp,query,orderByKey,endAt,limitToLast} from "firebase/database";

import {colors,view,WIDTH,HEIGHT,CAP,GRACE} from "../game/arena.mjs";
import {joinRoom,leaveRoom,runFrame,expiration,inputHistorySize} from "../game/room.mjs";
import {normalizeSkin} from "../game/skin.mjs";
import {glyphLanding} from "./page-bridges.mjs";
import {checkedScene,fullPageLimits} from "./room-scene.mjs";
import {DEFAULT_ROOM_ID,DEFAULT_MAP_ID,DEFAULT_MAP_SOURCE,LEGACY_EDITION_ROOM_ID,EDITION_URL,resolveRoomId} from "./default-edition.mjs";
// Ordered, fixed-width keys allow one bounded RTDB query across rule versions.
const rulesKey="v0006";
const historicalMatches=["/rounds/impact-v3/match","/rounds/avatar-v2/match","/match"];
const roomIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isRoomCode=code=>typeof code==="string"&&/^[1-9][0-9]{4}$/.test(code);
export const CODE_STALE_MS=7*24*3600*1000;
// What a room code's slot should hold after this room asks for it: the room and
// the time, if the code is free, already this room's, or unused for a week;
// otherwise nothing changes (undefined ends the transaction).
export function claimCode(current,room,time){
  if(current&&current.room!==room&&time-(current.at||0)<CODE_STALE_MS)return undefined;
  return {room,at:time};
}
const sceneByteLimit=640*1024;
const legacyByteLimit=64*1024;
const thumbnail=/^data:image\/(?:jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const mapError=()=>Error("Invalid room map. Import the page again.");
const isText=(s,length)=>typeof s==="string"&&s.length<=length;
function mapByteLimit(map){
  if(map?.scene?.version===2)return fullPageLimits.maxBytes;
  return map?.scene===undefined?legacyByteLimit:sceneByteLimit;
}
function checkRelayGeometry(scene,tiles){
  const relays=scene.nodes.filter(n=>n.relay);
  if(!relays.length)return;
  const byId=new Map(tiles.map(t=>[t.id,t])),owners=new Map();
  for(const n of scene.nodes)if(n.tileId)owners.set(n.tileId,(owners.get(n.tileId)||0)+1);
  if(tiles.some(t=>!t.id.startsWith("web-")||!owners.has(t.id)))throw mapError();
  for(const n of relays){
    if(owners.get(n.tileId)!==1)throw mapError();
    const t=byId.get(n.tileId);
    if(n.kind!=="text"){
      // Rounded corners and later paint can shorten a visible box edge.
      const [top,right,bottom,left]=n.clip||[0,0,0,0];
      if(t.x<Math.round(n.x+left)||t.x+t.w>Math.round(n.x+n.w-right)||
         t.y!==Math.max(0,Math.round(n.y+top))||t.y+t.h>Math.round(n.y+n.h-bottom))throw mapError();
      continue;
    }
    const expected=glyphLanding(n,n.tileGlyphs,scene.contentWidth??scene.width,scene.height);
    if(!expected||t.x!==expected.x||t.y!==expected.y||t.w!==expected.w||t.h!==expected.h)throw mapError();
  }
}
export function checkedMap(map){
  const whole=map?.scene?.version===2;
  const worldHeight=whole?map.scene.height:HEIGHT;
  const minTiles=whole?fullPageLimits.minTiles:(map?.scene===undefined?4:3);
  const tileIdPattern=whole?/^(?:web-[0-9]+|step-[1-9][0-9]*)$/:/^web-[0-9]+$/;
  if(!map || !isText(map.id,48) || !/^web-[0-9a-f]{16}$/.test(map.id) || !isText(map.title,80)
    || !isText(map.source,2048) || !Array.isArray(map.tiles) || map.tiles.length<minTiles || map.tiles.length>(whole?fullPageLimits.maxTiles:12))throw mapError();
  let source;
  try{source=new URL(map.source);}catch{throw mapError();}
  if(source.protocol==="http:"){try{publicMapURL(map.source);}catch{throw mapError();}}
  else if(source.protocol!=="https:"||source.username||source.password)throw mapError();
  const ids=new Set(),images=new Set();
  const tiles=map.tiles.map(t=>{
    if(!t || !isText(t.id,48) || !tileIdPattern.test(t.id) || ids.has(t.id) || t.art!=="web"
      || !isText(t.title,72) || !isText(t.section,32) || !isText(t.body,140) || typeof t.fixed!=="boolean"
      || ![t.x,t.y,t.w,t.h].every(Number.isInteger) || t.x<0 || t.y<0 || t.w<=0 || t.h<=0
      || t.x+t.w>WIDTH || t.y+t.h>worldHeight)throw mapError();
    ids.add(t.id);
    const tile={id:t.id,title:t.title,section:t.section,body:t.body,art:t.art,fixed:t.fixed,x:t.x,y:t.y,w:t.w,h:t.h};
    for(const key of ["background","color","borderColor"]){
      if(t[key]==null)continue;
      if(!isText(t[key],7)||!/^#[0-9a-f]{6}$/i.test(t[key]))throw mapError();
      tile[key]=t[key];
    }
    if(t.image!=null){
      if(map.scene!==undefined||!isText(t.image,3500)||!thumbnail.test(t.image))throw mapError();
      images.add(t.image);
      if(images.size>4)throw mapError();
      tile.image=t.image;
    }
    return Object.freeze(tile);
  });
  if(!whole&&(!tiles.some(t=>t.fixed)||!tiles.some(t=>!t.fixed)))throw mapError();
  const checked={id:map.id,source:map.source,title:map.title,tiles:Object.freeze(tiles)};
  if(map.scene!==undefined){
    checked.scene=checkedScene(map.scene,ids);
    checkRelayGeometry(checked.scene,tiles);
  }
  return Object.freeze(checked);
}
function storedMap(frozen){
  if(!isText(frozen?.json,fullPageLimits.maxBytes))throw mapError();
  const bytes=new TextEncoder().encode(frozen.json).byteLength;
  if(bytes>fullPageLimits.maxBytes)throw mapError();
  const raw=JSON.parse(frozen.json);
  if(bytes>mapByteLimit(raw))throw mapError();
  return checkedMap(raw);
}
const isLegacyEdition=map=>map?.scene?.version===2&&map.source===EDITION_URL;
let bundledEdition;
async function getBundledEdition(){
  if(!bundledEdition){
    const {default:asset}=await import("../editions/mdn-bears/map.json",{with:{type:"json"}});
    const map=checkedMap(asset);
    if(map.id!==DEFAULT_MAP_ID||map.source!==DEFAULT_MAP_SOURCE||map.scene?.version!==2)throw mapError();
    bundledEdition={map,json:JSON.stringify(map)};
  }
  return bundledEdition;
}
async function verifyDefaultMap(map){
  if(map.id!==DEFAULT_MAP_ID||map.source!==DEFAULT_MAP_SOURCE||map.scene?.version!==2)throw mapError();
  const edition=await getBundledEdition();
  // Both operands have passed the same schema; even a copied ID must have the
  // exact frozen geometry, text measurements, raster images and fonts.
  if(JSON.stringify(map)!==edition.json)throw mapError();
  return edition.map;
}
export function createRoomClient(app){
  const auth=getAuth(app),db=getDatabase(app);
  // Peers sharing a room must agree on how blasts change collision geometry.
  const path="playfield/v1";
  const listeners=new Set(),linkListeners=new Set();
  const cachedMaps=new Map(),skinWatches=new Map();
  let session=null,offset=0;
  const now=()=>Date.now()+offset;
  const watchAccount=callback=>onAuthStateChanged(auth,callback);
  function watchMatch(callback,onLink){
    if(onLink)linkListeners.add(onLink);
    listeners.add(callback);
    if(session?.ready && session.latest)callback(session.latest);
    return ()=>{listeners.delete(callback);linkListeners.delete(onLink);};
  }
  function inputLink(s,connected){
    if(session===s&&s.ready)for(const callback of linkListeners)callback(connected);
  }
  async function authenticate(kind,email,password){
    if(kind==="google")return signInWithPopup(auth,new GoogleAuthProvider());
    if(kind==="register")return createUserWithEmailAndPassword(auth,email,password);
    return signInWithEmailAndPassword(auth,email,password);
  }
  const logout=()=>signOut(auth);
  function stop(s){
    if(!s||session!==s)return;
    s.ready=false;
    session=null;
    for(const off of s.offs)off();
  }
  function detach(){
    stop(session);
    for(const entry of skinWatches.values()){entry.off();entry.subscribers.clear();}
    skinWatches.clear();
  }
  // Auth UIDs are single RTDB keys, even when custom-auth IDs are used.
  const validUid=uid=>typeof uid==="string"&&uid.length>0&&uid.length<=128&&!/[.#$\[\]\/\x00-\x1f\x7f]/.test(uid);
  const skinRef=uid=>ref(db,path+"/profiles/"+uid+"/skin");
  async function savePlayerSkin(value){
    const uid=auth.currentUser?.uid;
    if(!validUid(uid))throw Object.assign(Error("Sign in to your account first."),{status:401});
    const skin=normalizeSkin(value);
    if(value!==null&&!skin)throw Error("Invalid avatar format. Generate the avatar again.");
    await set(skinRef(uid),skin);
  }
  function watchPlayerSkin(uid,callback){
    const viewer=auth.currentUser?.uid;
    if(!viewer||!validUid(uid)){callback(null);return ()=>{};}
    const key=viewer+"/"+uid;
    let entry=skinWatches.get(key);
    if(!entry){
      entry={subscribers:new Set(),value:undefined,off:()=>{}};
      skinWatches.set(key,entry);
      const notify=value=>{
        if(skinWatches.get(key)!==entry)return;
        entry.value=auth.currentUser?.uid===viewer?value:null;
        for(const handle of entry.subscribers)handle.callback(entry.value);
      };
      entry.off=onValue(skinRef(uid),snap=>notify(normalizeSkin(snap.val())),()=>notify(null));
    }
    const handle={callback};
    entry.subscribers.add(handle);
    if(entry.value!==undefined)callback(entry.value);
    return ()=>{
      if(!entry.subscribers.delete(handle)||entry.subscribers.size||skinWatches.get(key)!==entry)return;
      skinWatches.delete(key);
      entry.off();
    };
  }
  async function profile(id){
    const color=(await get(ref(db,path+"/profiles/"+id+"/color"))).val();
    return {id,color:colors.includes(color)?color:colors[0]};
  }
  function publish(s){
    if(s===session && s.ready && s.latest)for(const callback of listeners)callback(s.latest);
  }
  function received(s,record){
    if(s!==session)return;
    const unchanged=s.record?.state===record?.state;
    s.record=record;
    if(unchanged)return;
    const state=record?JSON.parse(record.state):null;
    s.membership=state?.membership||"";
    s.people=state?.people;
    const player=s.people?.[s.id];
    s.latest=player?.seat===s.seat?view(state,s.id,s.map):null;
    if(s.latest&&s.roomId)s.latest.roomId=s.roomId;
    if(s.latest&&s.edges.length&&s.edges[0].serial<=player.seq){
      s.edges=s.edges.filter(edge=>edge.serial>player.seq);
      if(s.local)s.local={...s.local,edges:s.edges};
    }
    publish(s);
  }
  function beginSession(id,seat,roomId){
    roomId=resolveRoomId(roomId);
    if(roomId!=null && (typeof roomId!=="string"||!roomIdPattern.test(roomId)))throw Error("This room link is invalid.");
    stop(session);
    const roomPath=roomId?path+"/privateRooms/"+roomId.toLowerCase():path+"/rooms/night-edition-2";
    const matches=ref(db,roomPath+"/rounds/matches"),inputsPath=roomPath+"/rounds/inputs/"+rulesKey;
    const s={id,seat,roomId,roomPath,matches,room:ref(db,roomPath+"/rounds/matches/"+rulesKey),inputs:ref(db,inputsPath),map:undefined,
      input:ref(db,inputsPath+"/"+id+"/"+seat),offs:[],rows:[],requests:[],record:null,latest:null,
      local:null,edges:[],ready:false,connected:false,frame:null,readError:null,writeError:null,forceSend:true};
    session=s;
    return s;
  }
  // Guests may preview the immutable scene before joining. Cache the promise so
  // preflight and the actual join coalesce, and scope it to the signed-in user.
  function rememberMap(key,request){
    cachedMaps.delete(key);
    cachedMaps.set(key,request);
    if(cachedMaps.size>3)cachedMaps.delete(cachedMaps.keys().next().value);
    return request;
  }
  async function readRoomMap(roomId){
    const uid=auth.currentUser?.uid;
    if(!uid)throw Object.assign(Error("Sign in to your account first."),{status:401});
    if(typeof roomId!=="string"||!roomIdPattern.test(roomId))throw Error("This room link is invalid.");
    const normalized=resolveRoomId(roomId.toLowerCase()),key=uid+"/"+normalized;
    const cached=cachedMaps.get(key);
    if(cached)return cached;
    const request=get(ref(db,path+"/privateRooms/"+normalized+"/map")).then(snap=>{
      const frozen=snap.val();
      if(!frozen)throw Object.assign(Error("Room not found. Check your invite link."),{status:404});
      const map=storedMap(frozen);
      return normalized===DEFAULT_ROOM_ID?verifyDefaultMap(map):map;
    });
    rememberMap(key,request);
    try{return await request;}
    catch(error){if(cachedMaps.get(key)===request)cachedMaps.delete(key);throw error;}
  }
  async function loadMap(s,offered){
    if(!s.roomId){
      if(offered!=null)throw Error("Create a new room to use this page as a map.");
      return;
    }
    const roomId=s.roomId.toLowerCase();
    const pinned=roomId===DEFAULT_ROOM_ID,legacy=roomId===LEGACY_EDITION_ROOM_ID;
    if(offered==null){
      try{s.map=await readRoomMap(roomId);return;}
      catch(error){
        if(!pinned||error.status!==404)throw error;
        // A first visitor can follow an invitation before the first round exists.
        offered=(await getBundledEdition()).map;
      }
    }
    let map=checkedMap(offered);
    if(pinned)map=await verifyDefaultMap(map);
    if(legacy&&!isLegacyEdition(map))throw mapError();
    const json=JSON.stringify(map);
    if(new TextEncoder().encode(json).byteLength>mapByteLimit(map))throw mapError();
    const node=ref(db,s.roomPath+"/map");
    // Only the first commit fills this slot. A retry carries the same account and canonical layout.
    const result=await runTransaction(node,current=>session===s && current===null?{creator:s.id,json}:undefined,{applyLocally:false});
    const frozen=result.snapshot.val();
    let committed=map;
    if(!frozen||frozen.creator!==s.id||frozen.json!==json){
      if(!frozen||(!pinned&&!legacy))throw Error("This room link is already in use. Open the invite link to join, or create a new room.");
      committed=storedMap(frozen);
      if(pinned)committed=await verifyDefaultMap(committed);
      // The older shared edition was measured in the first creator's browser.
      if(legacy&&!isLegacyEdition(committed))throw mapError();
    }
    rememberMap(s.id+"/"+s.roomId.toLowerCase(),Promise.resolve(committed));
    s.map=committed;
  }
  // Membership requests travel on the existing per-seat input path. An active
  // host admits one request in an ordinary frame, without a second match writer.
  // Every admission or departure changes the token, so a queued old request
  // cannot reclaim a replaced or vacated seat, even after a host handoff.
  function membershipWrite(record,request,time,map,previous){
    const {id,seat,action,color,token}=request;
    const next=action==="join"?joinRoom(record,id,color,seat,time,map,previous):leaveRoom(record,id,seat,time,map);
    if(next){
      // Keep the Firebase record and input schemas unchanged. The token is
      // carried inside the same game-state string as the seats it guards.
      const state=JSON.parse(next.state);
      state.membership=token;
      next.state=JSON.stringify(state);
    }
    return next;
  }
  function membershipRequest(row){
    if(row.serial!==0)return null;
    let value;
    try{value=JSON.parse(row.input);}catch{return null;}
    if(!value||!["join","leave"].includes(value.action)||!roomIdPattern.test(value.token)||
      (value.base!==""&&!roomIdPattern.test(value.base))||value.action==="join"&&!colors.includes(value.color))return null;
    return {id:row.id,seat:row.seat,seen:row.seen,action:value.action,color:value.color,base:value.base,token:value.token};
  }
  function advanceMatch(s,record){
    const time=now(),inputs=s.local?[...s.rows,s.local]:s.rows;
    const frame=runFrame(record,s.id,s.seat,time,inputs,s.map);
    if(!frame||!s.requests.length)return frame;
    const base=record.state===s.record?.state?s.membership:JSON.parse(record.state).membership||"";
    for(const request of s.requests){
      if(request.base!==base||time-request.seen>6000)continue;
      const next=membershipWrite(frame,request,time,s.map);
      if(next)return next;
    }
    return frame;
  }
  async function changeMembership(s,action,color,previous,canRetry=true){
    const token=crypto.randomUUID(),request={id:s.id,seat:s.seat,action,color,token};
    const matches=person=>action==="join"?person?.seat===s.seat&&person.color===color:person?.seat!==s.seat;
    const done=()=>matches(s.people?.[s.id]);
    const started=Date.now();
    let sentBase,observedAt=s.record?.at,lastProgress=started;
    while(session===s&&s.record?.host&&now()-s.record.at<expiration&&Date.now()-started<5500){
      if(done())return true;
      if(s.readError)throw s.readError;
      if(action==="leave"&&s.record.host===s.id)break;
      if(action==="join"&&!s.people?.[s.id]&&Object.values(s.people||{}).filter(p=>now()-p.seen<=GRACE).length>=CAP)return false;
      const base=s.membership;
      if(base!==sentBase){
        const input=JSON.stringify({action,color,token,base});
        await set(s.input,{serial:0,input,seen:serverTimestamp()});
        sentBase=base;
        lastProgress=Date.now();
      }
      if(s.record?.at!==observedAt){observedAt=s.record?.at;lastProgress=Date.now();}
      // A fresh join record can have a host that is not running its loop yet.
      // Bootstrap or take over directly when the observed frame clock stalls.
      if(Date.now()-lastProgress>=500)break;
      await new Promise(resolve=>setTimeout(resolve,35));
    }
    if(session!==s)throw expired();
    if(done())return true;
    try{
      const result=await runTransaction(s.room,record=>{
        if(session!==s)return;
        // A host can finish our request while this fallback awaits a compare-and-set.
        if(record&&matches(JSON.parse(record.state).people?.[s.id]))return;
        return membershipWrite(record,request,now(),s.map,previous);
      },{applyLocally:false});
      return result.committed||done();
    }catch(error){
      if(session!==s)throw expired();
      if(!/maxretry/i.test(String(error?.code)+" "+error?.message))throw error;
      if(done())return true;
      if(canRetry)return changeMembership(s,action,color,previous,false);
      throw Error("The room is still assigning player slots. Try again in a moment.");
    }
  }
  function subscribe(s){
    const report=e=>{s.readError=e;};
    s.offs.push(onValue(ref(db,".info/serverTimeOffset"),snap=>{if(s===session)offset=snap.val()||0;}));
    s.offs.push(onValue(ref(db,".info/connected"),snap=>{
      s.connected=!!snap.val();
      if(!s.connected)inputLink(s,false);
      if(s.connected){
        s.forceSend=true;
        onDisconnect(s.input).remove().catch(e=>{s.writeError=e;});
      }
    }));
    // RTDB delivers committed snapshots in order. Transaction promises never overwrite this stream.
    // The SDK hashes the local snapshot at the exact transaction path. A
    // bounded parent query alone does not warm this default-query cache.
    const first=new Promise((resolve,reject)=>{
      s.offs.push(()=>reject(expired()));
      s.offs.push(onValue(s.room,snap=>{received(s,snap.val());resolve();},error=>{report(error);reject(error);}));
    });
    s.offs.push(onValue(s.inputs,snap=>{
      const rows=[];
      for(const [id,connections] of Object.entries(snap.val()||{})){
        for(const [seat,packet] of Object.entries(connections||{})){
          if(packet&&Number.isFinite(packet.seen)&&Number.isSafeInteger(packet.serial)&&typeof packet.input==="string"){
            rows.push({id,seat,serial:packet.serial,seen:packet.seen,input:packet.input,edges:packet.edges});
          }
        }
      }
      s.requests=[];
      s.rows=rows.filter(row=>{
        const request=membershipRequest(row);
        if(!request)return true;
        s.requests.push(request);
        return false;
      });
    },report));
    return first;
  }
  function sendControls(keys,serial,seat){
    const s=session;
    if(!s?.ready||!s.connected||s.id!==auth.currentUser?.uid||s.seat!==seat||!s.latest)return null;
    const previous=s.local;
    if(!Number.isSafeInteger(serial)||(previous&&serial<=previous.serial))return null;
    const seen=now(),input=JSON.stringify(keys);
    if(!s.forceSend && previous?.input===input && seen-previous.seen<320)return null;
    s.forceSend=false;
    if(!previous||previous.input!==input){
      s.edges=[...s.edges,{serial,input,seen}].slice(-inputHistorySize);
    }
    s.local={id:s.id,seat,serial,input,seen,edges:s.edges};
    // Queue the edge immediately. The host can advance its own input in the same turn.
    set(s.input,{serial,input,seen:serverTimestamp(),edges:s.edges}).then(()=>{
      if(s.connected)inputLink(s,true);
    }).catch(error=>{
      if(s.local?.serial===serial){s.writeError=error;s.forceSend=true;}
    });
    return serial;
  }
  async function previousMatch(s){
    // A client owns only its version. When a newer build joins, read exactly one
    // prior record, even if several numbered releases were skipped. An ended
    // or empty match still supersedes older terrain.
    const latest=await get(query(s.matches,orderByKey(),endAt(rulesKey),limitToLast(1)));
    if(latest.exists()){
      let previous=null;
      latest.forEach(child=>{if(child.key!==rulesKey)previous=child.val();});
      return previous;
    }
    // Only the three releases before numbered matches need these named paths.
    for(const suffix of historicalMatches){
      const old=await get(ref(db,s.roomPath+suffix));
      if(old.exists())return old.val();
    }
    return null;
  }
  // ---- 5-digit room codes ------------------------------------------------------
  // A room made from a page gets a short code that others can type to join it.
  // roomCodes/<code> holds the room it points to and when someone last joined; a
  // code nobody has used for a week can be given to another room.
  async function roomCode(roomId){
    if(typeof roomId!=="string"||!roomIdPattern.test(roomId))return null;
    const id=resolveRoomId(roomId.toLowerCase());
    if(id===DEFAULT_ROOM_ID)return null;
    const claim=async code=>{
      const result=await runTransaction(ref(db,path+"/roomCodes/"+code),current=>claimCode(current,id,now()),{applyLocally:false});
      return result.committed&&result.snapshot.val()?.room===id;
    };
    const saved=(await get(ref(db,path+"/privateRooms/"+id+"/code"))).val();
    if(isRoomCode(saved)&&await claim(saved))return saved;
    for(let i=0;i<12;i++){
      const code=String(10000+Math.floor(Math.random()*90000));
      if(await claim(code)){await set(ref(db,path+"/privateRooms/"+id+"/code"),code);return code;}
    }
    return null;
  }
  async function findRoom(code){
    code=String(code??"").trim();
    if(!isRoomCode(code))throw Object.assign(Error("A room code is 5 digits."),{status:400});
    if(!auth.currentUser)throw Object.assign(Error("Sign in to your account first."),{status:401});
    const entry=(await get(ref(db,path+"/roomCodes/"+code))).val();
    if(!entry||typeof entry.room!=="string"||!roomIdPattern.test(entry.room)||now()-(entry.at||0)>=CODE_STALE_MS)
      throw Object.assign(Error("No room has the code "+code+". Check the number and try again."),{status:404});
    return entry.room;
  }
  const expired=()=>Object.assign(Error("This player joined from another window or the slot expired."),{status:409});
  async function api(data){
    const id=auth.currentUser?.uid;
    if(!id)throw Object.assign(Error("Sign in to your account first."),{status:401});
    if(!data)return profile(id);
    if(data.action==="join"){
      const s=beginSession(id,data.seat,data.roomId);
      let entered=false;
      try{
        await loadMap(s,data.map);
        if(session!==s)throw expired();
        await subscribe(s);
        const previous=s.record?null:await previousMatch(s);
        entered=await changeMembership(s,"join",data.color,previous);
        if(session!==s)throw expired();
        if(!entered)throw Error("All 8 player slots are full. Try again later.");
        await set(ref(db,path+"/profiles/"+id+"/color"),data.color);
        if(session!==s||!s.latest)throw expired();
        s.ready=true;
        publish(s);
        return s.latest;
      }catch(error){
        if(entered&&session===s){try{await changeMembership(s,"leave");}catch{}}
        remove(s.input).catch(()=>{});
        stop(s);
        throw Error(readable(error));
      }
    }
    const s=session;
    if(!s||s.id!==id||s.seat!==data.seat)throw expired();
    if(data.action==="leave"){
      s.ready=false;
      try{
        await changeMembership(s,"leave");
        await remove(s.input);
      }finally{stop(s);}
      return;
    }
    if(s.readError)throw Error(readable(s.readError));
    if(s.writeError){const error=s.writeError;s.writeError=null;throw Error(readable(error));}
    if(!s.connected||!s.record)throw Error("Reconnecting to the room…");
    if(!s.latest){stop(s);throw expired();}
    sendControls(data.keys,data.serial,data.seat);
    if(s.record.host===id||now()-s.record.at>=expiration){
      if(!s.frame){
        s.frame=runTransaction(s.room,r=>{
          if(session!==s||!s.ready)return;
          return advanceMatch(s,r);
        },{applyLocally:false}).finally(()=>{s.frame=null;});
      }
      await s.frame;
    }
    if(session!==s||!s.latest||!s.ready)throw expired();
    return s.latest;
  }
  return {watchAccount,authenticate,logout,detach,api,watchMatch,sendControls,readRoomMap,savePlayerSkin,watchPlayerSkin,roomCode,findRoom};
}
export function readable(e){
  const code=String(e?.code||e?.message||"");
  if(/unauthorized-domain/.test(code))return "Google sign-in is unavailable on this domain. Sign in with email instead.";
  if(/invalid-credential|wrong-password|user-not-found/.test(code))return "Incorrect email or password.";
  if(/email-already-in-use/.test(code))return "This email is already registered. Sign in to continue.";
  if(/popup-closed|cancelled-popup/.test(code))return "Google sign-in canceled.";
  if(/weak-password/.test(code))return "Your password must be at least 6 characters.";
  if(/invalid-email/.test(code))return "Enter a valid email address.";
  if(/permission.denied/i.test(code))return "This account cannot join the room right now.";
  if(/network|unavailable/i.test(code))return "Could not connect to the game. Check your network and try again.";
  return e?.message||"Something went wrong. Try again.";
}
