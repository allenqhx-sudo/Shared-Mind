"use client";
import {useEffect,useRef,useState} from "react";
import {WIDTH,HEIGHT,colors} from "../game/arena.mjs";
import {createPrediction} from "../game/prediction.mjs";
import {reporter,objects,createPresentation} from "../game/drawing.mjs";
import {Backdrop} from "./backdrop";

import {DEFAULT_ROOM_ID} from "./default-edition.mjs";
import {pastedMapURL} from "./public-map-url.mjs";
import edition from "../editions/mdn-bears/map.json" with {type:"json"};
import {pageViewport} from "./page-viewport.mjs";
import {usePageCamera} from "./page-camera";

type Keys={left:boolean;right:boolean;fire:boolean;jump:number;down:number;bomb:number;shot:number;clientAt:number};
const fresh=():Keys=>({left:false,right:false,fire:false,jump:0,down:0,bomb:0,shot:0,clientAt:0});
type Player={id:string;slot:number;color:string;lives:number;grenades:number;damage?:number;koTime?:number};
type Snapshot={phase:string;round:number;time:number;endAt:number;winner:string;myId:string;players:Player[];broken:string[];craters?:Crater[];damagedGlyphs?:number[];map?:WebMap};
const names=["Vermilion","Pine","Cobalt","Wheat","Violet","Rose","Lake blue","Chestnut"];
const phases:Record<string,string>={lobby:"Warm-up",countdown:"Starting in",fight:"Free-for-all",result:"Round over"};
const label=(p?:Player)=>p?"P"+String(p.slot+1).padStart(2,"0"):"—";
import {Platforms,sameCraters,sameGlyphDamage,type Crater,type WebMap} from "./platforms";
import {MapEntry,readRoomId,readMapDraft,setRoomInAddress,importAddressKey,importAttemptResult,type ImportWait} from "./map-entry";
import {TopBar} from "./top-bar";
import {GameMenu} from "./game-menu";
import {createSoundDirector} from "../game/sound-cues.mjs";
import {play,music,duck} from "./sound.mjs";
import {FightBanner,type BannerKind} from "./fight-banner";
import {bannerCue} from "./fight-banner.mjs";
import {Swatch} from "./pixel-ui";
import {Lava,CutTitle,Sub,Card,Hint,useScreenSize,useOpening} from "./collage-ui";

function Arriving({children}:{children:React.ReactNode}){
  return <div className={"cl-screen"+useOpening()}>{children}</div>;
}

const PORTRAIT={w:180,h:168,feet:160,scale:4};
import {getAuth} from "firebase/auth";
import {api,readable,readRoomMap,sendControls,watchMatch,roomCode,findRoom} from "./firebase-client.mjs";
const homeMap=edition as unknown as WebMap;

type EntryDraft={id:string;source:string|File;map:WebMap;viewportKey:string;fallback:boolean;partial:boolean};
type PagePhase="reading"|"running"|"layout"|"static";
const pageStatus:Record<PagePhase,string>={
  reading:"Reading the website…",running:"Rendering in your browser…",
  layout:"Building the map…",static:"Using the static layout…"
};
export async function prepareEntryMap(source:string|File,previous:EntryDraft|null,options:{
  viewport:ReturnType<typeof pageViewport>;signal:AbortSignal;getIdToken:()=>Promise<string>;onPhase:(phase:PagePhase)=>void
}):Promise<EntryDraft>{
  const {viewport,signal}=options;
  const viewportKey=typeof source==="string"?viewport.width+"x"+viewport.height:"";
  signal.throwIfAborted();
  const url=typeof source==="string"?pastedMapURL(source,false).href:null;
  const retry=previous?.source===source&&previous.viewportKey===viewportKey?previous:null;
  let fallback=false,partial=false,map:WebMap;
  // Each URL submission reads the current page. Only a retry of a failed room
  // creation can reuse its ID, after the freshly rendered map matches.
  if(url!==null){
    // Every website, including the game's own editions, is copied by the page
    // reader: the live page first, then its static copy when that is richer.
    const {importPageMap}=await import("./daw-import.mjs");
    signal.throwIfAborted();
    const level=await importPageMap(url,options);
    map=level.map;
    partial=level.partial;
    fallback=level.fallback;
  }else{
    const {importLocalPageMap}=await import("./daw-import.mjs");
    signal.throwIfAborted();
    map=retry?.map??await importLocalPageMap(source,{viewport,signal});
  }
  signal.throwIfAborted();
  const id=retry&&retry.map.id===map.id?retry.id:crypto.randomUUID();
  return {id,source,map,viewportKey,fallback,partial};
}

export default function Arena({signed,userId,logout,children,started=true,onBack}:{signed:boolean;userId?:string;logout:()=>Promise<void>;children?:React.ReactNode;started?:boolean;onBack?:()=>void}){
  const screen=useScreenSize();
  const [color,pick]=useState(colors[0]),[joined,setJoined]=useState(false),[busy,setBusy]=useState(false),[message,say]=useState(""),[snap,show]=useState<Snapshot|null>(null),[help,setHelp]=useState(false),[size,setSize]=useState({width:WIDTH,height:HEIGHT});
  // Everyone plays the regular character in their chosen colour (photo avatars were removed).
  type Skin={v:number;palette:string[];pixels:string};
  const equipped:Skin|null=null,makingAvatar=false;
  const skins=useRef(new Map<string,Skin>());
  const [roomId,setRoomId]=useState(readRoomId);
  const [code,setCode]=useState<string|null>(null),matchIdRef=useRef<string|null>(null);
  // a code typed on the player screen: find its room, then join it
  async function joinCode(typed:string){
    if(pending.current)return;
    setEntryError("");say("");setOpening("code");setBusyLabel("Finding the room…");
    try{
      const id=await findRoom(typed);
      setRoomInAddress(id);setRoomId(id);setOpening(null);
      await join(color,undefined,id);
    }catch(err){setOpening(null);setBusyLabel("");setEntryError(readable(err));}
  }
  const [sourceDraft,setSourceDraft]=useState(readMapDraft);
  const [focusUrl,setFocusUrl]=useState(Boolean(sourceDraft)),[busyLabel,setBusyLabel]=useState("");
  const [opening,setOpening]=useState<"room"|"map"|"code"|null>(null),[entryError,setEntryError]=useState("");
  const [waits,setWaits]=useState<Map<string,ImportWait>>(()=>new Map());
  useEffect(()=>{setWaits(new Map());},[userId]);
  const [preview,setPreview]=useState<{room:string;map:WebMap}|null>(null);
  useEffect(()=>{
    let current=true;
    const id=roomId??DEFAULT_ROOM_ID;
    // The public edition is already bundled. Read its room metadata once, at join.
    if(signed&&id.toLowerCase()!==DEFAULT_ROOM_ID)readRoomMap(id).then((map:WebMap)=>{
      if(current)setPreview({room:id,map});
    }).catch(()=>{ /* Joining reports any unavailable room with the normal error. */ });
    return ()=>{current=false;};
  },[signed,roomId]);
  const draft=useRef<EntryDraft|null>(null);
  const mapRequest=useRef<AbortController|null>(null);
  const [mapNotice,setMapNotice]=useState(""),[canCancelImport,setCanCancelImport]=useState(false);
  useEffect(()=>()=>mapRequest.current?.abort(),[]);
  useEffect(()=>{
    if(!mapNotice)return;
    const timer=setTimeout(()=>setMapNotice(""),8000);
    return ()=>clearTimeout(timer);
  },[mapNotice]);
  const frame=useRef<HTMLDivElement>(null),ink=useRef<HTMLCanvasElement>(null),avatar=useRef<HTMLCanvasElement>(null),helpButton=useRef<HTMLButtonElement>(null);
  const keys=useRef(fresh()),seat=useRef(""),seq=useRef(0),active=useRef(false),pending=useRef(false),touched=useRef(false);
  const held=useRef(new Map<string,string>()),inputOffline=useRef(false);
  const roomMap=signed&&preview?.room===(roomId??DEFAULT_ROOM_ID)?preview.map:undefined;
  const displayMap=joined?snap?.map:(roomMap??homeMap);
  const full=displayMap?.scene?.version===2;
  const worldHeight=full?displayMap!.scene!.height:HEIGHT;
  // A classic scrollbar already reduced the width measured by the source document.
  const contentWidth=full?(displayMap!.scene!.contentWidth??WIDTH):WIDTH;
  const pageScale=size.width/contentWidth;
  const scale=full?(joined?Math.max(.68,pageScale):pageScale):(joined||displayMap?Math.min:Math.max)(size.width/WIDTH,size.height/HEIGHT);
  const viewWidth=full?Math.ceil(size.width/scale):WIDTH,viewHeight=full?Math.ceil(size.height/scale):HEIGHT;
  const camera=usePageCamera(frame,full?(joined?"match/":"preview/")+displayMap!.id:null,scale,viewWidth,viewHeight,worldHeight);
  const [prediction]=useState(createPrediction),[presentation]=useState(createPresentation),[director]=useState(createSoundDirector);
  const lastSnapshot=useRef<Snapshot|null>(null),hudKey=useRef("");
  // the banner on screen: FIGHT!, KNOCK OFF or K.O.
  const [banner,setBanner]=useState<{kind:BannerKind;at:number}|null>(null);
  function clearMatch(){
    prediction.reset();
    presentation.reset();
    director.reset();
    setBanner(null);
    lastSnapshot.current=null;
    hudKey.current="";
    held.current.clear();
    inputOffline.current=false;
    keys.current=fresh();
  }
  function update(s:Snapshot){
    if(!active.current||s===lastSnapshot.current)return;
    inputOffline.current=false;
    const previous=lastSnapshot.current;
    const changedTerrain=!sameCraters(previous?.craters,s.craters)||!sameGlyphDamage(previous?.damagedGlyphs,s.damagedGlyphs);
    lastSnapshot.current=s;
    const now=performance.now();
    prediction.accept(s,now);
    presentation.accept(s,now);
    // FIGHT!, KNOCK OFF and K.O., judged from the server's own snapshots; a new banner replaces the one on screen
    const kind=bannerCue(previous,s);
    if(kind)setBanner({kind,at:now});
    const me=s.players.find(p=>p.id===s.myId);
    const countdown=s.phase==="countdown"?Math.ceil((s.endAt-s.time)/1000):0;
    const hud=[s.map?.id,s.phase,s.round,s.winner,...s.players.map(p=>p.id),me?.lives,me?.grenades,me?.damage??0,!!me?.koTime,countdown,...s.broken].join("|");
    if(changedTerrain||hud!==hudKey.current){hudKey.current=hud;show(s);}
  }
  useEffect(()=>{
    const root=frame.current!;
    const ro=new ResizeObserver(()=>{
      const {clientWidth:width,clientHeight:height}=root;
      if(width>0&&height>0)setSize({width,height});
    });
    ro.observe(root);
    return ()=>ro.disconnect();
  },[]);
  useEffect(()=>{
    const c=ink.current?.getContext("2d");
    if(!c)return;
    if(!joined){c.clearRect(0,0,c.canvas.width,c.canvas.height);return;}
    let id=0;
    const draw=(t:number)=>{
      const scene=presentation.sample(t,prediction.sample(t),keys.current);
      if(scene){
        const me=scene.players.find((p:Player)=>p.id===scene.myId);
        const target=me?.lives?me:scene.players.find((p:Player)=>p.lives&&!p.koTime);
        const inFlight=target&&lastSnapshot.current?.players.find(p=>p.id===target.id)?.koTime;
        const view=camera.sample(inFlight?undefined:target);
        if(full&&ink.current)ink.current.style.transform="translate("+view.x+"px,"+view.y+"px)";
        objects(c,scene,t/1000,scene.myId,0,undefined,full?view:undefined,skins.current);
        for(const cue of director.update(scene)){play(cue.name,cue.level);if(cue.name==="win"||cue.name==="lose")duck(3);}
      }
      id=requestAnimationFrame(draw);
    };
    id=requestAnimationFrame(draw);
    return ()=>cancelAnimationFrame(id);
  },[joined,prediction,presentation,director,full,camera.sample]);
  // the battle loop while in a room, the softer one on every screen before it
  useEffect(()=>{music(joined?"battle":"menu");},[joined]);
  useEffect(()=>{const c=avatar.current?.getContext("2d");if(c){c.imageSmoothingEnabled=false;c.clearRect(0,0,PORTRAIT.w,PORTRAIT.h);reporter(c,PORTRAIT.w/2,PORTRAIT.feet,color,1,0,PORTRAIT.scale,0,equipped);}},[color,joined,equipped,started,signed]);
  async function join(c:string,source?:string|File,room?:string){
    const address=typeof source==="string"?importAddressKey(source):"";
    const viewport=pageViewport(window.innerWidth,window.innerHeight);
    const wait=waits.get(address);
    if(pending.current||makingAvatar||(wait?.until??0)>Date.now())return;
    pending.current=true;setBusy(true);setOpening(room?"code":source===undefined?"room":"map");setEntryError("");say("");
    try{
      touched.current=true;
      let matchId=room??roomId,map:WebMap|undefined,notice="";
      const defaultEntry=source===undefined&&(matchId===null||matchId.toLowerCase()===DEFAULT_ROOM_ID);
      if(defaultEntry){
        matchId=DEFAULT_ROOM_ID;setBusyLabel("Opening the map…");
        try{await readRoomMap(DEFAULT_ROOM_ID);}
        catch(error){if((error as {status?:number}).status!==404)throw error;map=homeMap;}
      }
      if(source!==undefined){
        const controller=new AbortController();
        mapRequest.current=controller;
        setCanCancelImport(typeof source==="string");
        setBusyLabel(typeof source==="string"?pageStatus.reading:"Reading the local file…");
        function importAccount(){
          const account=getAuth().currentUser;
          if(!userId||account?.uid!==userId)throw Error("Sign in again to import a website.");
          return account;
        }
        if(typeof source==="string")importAccount();
        const prepared=await prepareEntryMap(source,draft.current,{
          viewport,signal:controller.signal,getIdToken:()=>importAccount().getIdToken(),
          onPhase:phase=>setBusyLabel(pageStatus[phase])
        });
        controller.signal.throwIfAborted();
        if(typeof source==="string")importAccount();
        setCanCancelImport(false);
        mapRequest.current=null;
        draft.current=prepared;
        matchId=prepared.id;map=prepared.map;
        if(typeof source==="string")setSourceDraft(source);
        if(prepared.fallback)notice="This room uses the page’s static layout.";
        else if(prepared.partial)notice="This room uses the captured portion of the page.";
      }
      setBusyLabel(source===undefined?"Joining…":"Creating room…");clearMatch();seat.current=crypto.randomUUID();seq.current=Math.max(seq.current,Date.now()*10);
      const s=await api({action:"join",seat:seat.current,color:c,roomId:matchId??undefined,map});
      if(matchId!==null){
        if(source!==undefined&&map)setPreview({room:matchId,map});
        setRoomInAddress(matchId);setRoomId(matchId);
      }
      if(address)setWaits(previous=>importAttemptResult(previous,address));
      setMapNotice(notice);
      draft.current=null;setFocusUrl(false);active.current=true;update(s);setJoined(true);
      // the room's 5-digit code, for others to type in (rooms made from a page)
      setCode(null);
      if(matchId&&matchId.toLowerCase()!==DEFAULT_ROOM_ID){const asked=matchId;roomCode(asked).then(c=>{if(asked===matchIdRef.current)setCode(c);}).catch(()=>{});}
      matchIdRef.current=matchId;
      frame.current?.focus({preventScroll:true});
    }catch(err){
      if(mapRequest.current?.signal.aborted)return;
      const failure=err as {name?:string;status?:number;code?:string;message?:string;retryAfterSeconds?:number};
      if(address&&failure?.name==="SourceError"&&failure.status===429){
        const receivedAt=Date.now();
        setWaits(previous=>importAttemptResult(previous,address,failure,receivedAt));
      }else setEntryError(failure?.name==="SourceError"&&failure.message?failure.message:readable(err));
    }finally{mapRequest.current=null;setCanCancelImport(false);pending.current=false;setBusy(false);setOpening(null);setBusyLabel("");}
  }
  useEffect(()=>{let valid=true;
    if(signed)api().then(p=>{if(!valid||touched.current)return;pick(p.color);}).catch(()=>{if(valid)say("Couldn't load your saved color. Pick a color to join.");});
    return()=>{valid=false;};},[signed]);
  useEffect(()=>{if(!joined)return;let valid=true,timer:ReturnType<typeof setTimeout>;let last=0;
    const unsubscribe=watchMatch(update,(connected:boolean)=>{
      inputOffline.current=!connected;
      const at=performance.now();
      prediction.link(at,connected);
      presentation.link(at,connected);
    });
    // The host's simulation transaction can take a full network round trip.
    // Keep held input fresh on its independent RTDB path during that wait.
    const heartbeat=setInterval(()=>{
      if(active.current)sendControls(keys.current,++seq.current,seat.current);
    },100);
    const poll=async()=>{last=performance.now();try{
      await api({action:"pulse",seat:seat.current,serial:++seq.current,keys:{...keys.current}});
      if(valid&&active.current)say("");
    }catch(e){if(valid&&active.current){const err=e as Error & {status?:number};say(err.message||"Connection lost. Reconnecting…");
      if(err.status===409||err.status===401){active.current=false;setJoined(false);clearMatch();show(null);return;}}}
    if(valid)timer=setTimeout(poll,Math.max(8,80-(performance.now()-last)));};void poll();
    return()=>{valid=false;clearTimeout(timer);clearInterval(heartbeat);unsubscribe();};},[joined]);
  function dispatchInput(){
    if(!active.current)return;
    const at=performance.now();
    const packet={...keys.current,clientAt:at};
    keys.current=packet;
    prediction.input(packet,at);
    sendControls(packet,++seq.current,seat.current);
  }
  function release(){
    held.current.clear();
    const k=keys.current;
    if(k.left||k.right||k.fire){
      keys.current={...k,left:false,right:false,fire:false};
      dispatchInput();
    }
  }
  function control(code:string,on:boolean,source=code){
    if(!active.current)return;
    const wasPressed=held.current.has(source);
    if(wasPressed===on)return;
    if(on)camera.follow();
    if(on)held.current.set(source,code);
    else held.current.delete(source);
    const down=new Set(held.current.values());
    const k={...keys.current,left:down.has("KeyA")||down.has("ArrowLeft"),right:down.has("KeyD")||down.has("ArrowRight"),fire:down.has("KeyJ")||down.has("KeyZ")};
    // Retain held directions through a disconnect. A tap completed offline
    // cannot be timestamped as a fresh jump or throw by a reconnect heartbeat.
    if(on&&!inputOffline.current){
      if(["ArrowUp","KeyW","Space"].includes(code))k.jump++;
      if(["ArrowDown","KeyS"].includes(code))k.down++;
      if(["KeyK","KeyX"].includes(code))k.bomb++;
      if(["KeyJ","KeyZ"].includes(code))k.shot++;
    }
    if(k.left===keys.current.left&&k.right===keys.current.right&&k.fire===keys.current.fire&&
       k.jump===keys.current.jump&&k.down===keys.current.down&&k.bomb===keys.current.bomb&&k.shot===keys.current.shot)return;
    keys.current=k;
    dispatchInput();
  }
  useEffect(()=>{const codes=["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Space","KeyW","KeyA","KeyS","KeyD","KeyJ","KeyK","KeyX","KeyZ"];
    const press=(e:KeyboardEvent)=>{if(e.code==="Escape"){setHelp(false);return;}if(!active.current||help||!codes.includes(e.code)||e.ctrlKey||e.metaKey||e.altKey)return;
      if(e.code==="Space"&&(e.target as HTMLElement)?.closest("button,a"))return;e.preventDefault();control(e.code,e.type==="keydown");};
    window.addEventListener("keydown",press);window.addEventListener("keyup",press);window.addEventListener("blur",release);document.addEventListener("visibilitychange",release);
    return()=>{window.removeEventListener("keydown",press);window.removeEventListener("keyup",press);window.removeEventListener("blur",release);document.removeEventListener("visibilitychange",release);};},[help]);
  async function leave(){setBusy(true);active.current=false;release();try{await api({action:"leave",seat:seat.current});}catch{say("You left the room. Your spot will be freed shortly.");}
    clearMatch();show(null);setEntryError("");setFocusUrl(true);setJoined(false);setBusy(false);}
  const me=snap?.players.find(p=>p.id===snap.myId);
  const damage=me?.damage??0;
  const status=snap?phases[snap.phase]:"Map preview";
  const countdown=snap?Math.max(0,Math.ceil((snap.endAt-snap.time)/1000)):0;
  return <main className="game" aria-label="Game" style={displayMap?.scene?{backgroundColor:displayMap.scene.background}:undefined}>
    <Backdrop seed={roomId??DEFAULT_ROOM_ID}/>
    <div className={"viewport"+(full?" full-page-viewport":"")} ref={frame} tabIndex={-1}
      onScroll={camera.scrolled} onWheel={camera.browse} onTouchMove={camera.browse}
      onPointerDown={e=>{const el=frame.current;if(el&&full&&e.clientX>=el.clientWidth)camera.browse();}}
      onKeyDown={e=>{if(["PageUp","PageDown","Home","End"].includes(e.key))camera.browse();}}
      aria-label="Arena" aria-hidden={!joined}>
      <div className={full?"page-space":"stage-space"} style={full?{width:contentWidth*scale,height:worldHeight*scale}:undefined}>
      <div className={"world"+(full?" whole-world":"")} style={{width:WIDTH,height:worldHeight,transform:full?"scale("+scale+")":"translate(-50%, -50%) scale("+scale+")",["--lip-px" as string]:lipPixel(scale)+"px"}}>
        <Platforms cameraY={camera.top} viewHeight={viewHeight} map={displayMap} craters={snap?.craters} damagedGlyphs={snap?.damagedGlyphs} broken={snap?.broken}/>
        <canvas ref={ink} width={viewWidth} height={viewHeight} className="ink" style={full?{width:viewWidth,height:viewHeight}:undefined}/>
      </div></div>
    </div>
    {children}
    {signed&&!joined&&started&&<Arriving><Lava/>
      <div className="cl-layout">
        <div className="cl-left">
          <canvas ref={avatar} className="cl-hero-sticker" width={PORTRAIT.w} height={PORTRAIT.h} aria-label={equipped?"Custom pixel avatar preview":names[colors.indexOf(color)]+" avatar preview"}/>
          <h1 id="character-title" className="sr-only">Choose your character</h1>
          <CutTitle text="PLAYER" cap={screen.px>1?30:22} seed={14} px={screen.px}/>
          <Sub>Which web page will you fight on?</Sub>
        </div>
        <div className="cl-cards">
          <Card head="COLOUR"><div className="pm-swatches" role="group" aria-label="Avatar color">{colors.map((c:string,i:number)=>
            <Swatch key={c} color={c} name={names[i]} chosen={c===color} disabled={busy} onPick={()=>{touched.current=true;pick(c);}}/>
          )}</div></Card>
          <MapEntry initialUrl={sourceDraft} px={screen.px}
            roomMap={roomMap} roomId={roomId} busy={busy} locked={makingAvatar} busyLabel={busyLabel} opening={opening} focusUrl={focusUrl} error={entryError} waits={waits}
            onCancelImport={canCancelImport?()=>mapRequest.current?.abort():undefined}
            onEdit={()=>{setEntryError("");say("");}}
            onPublic={()=>{draft.current=null;setPreview(null);setRoomInAddress(null);setRoomId(null);setEntryError("");say("");}}
            onJoin={source=>void join(color,source)}
            onCode={typed=>void joinCode(typed)}
            extra={[
              ...(onBack?[{key:"back",label:"Back",cap:12,disabled:busy||makingAvatar,onPick:onBack}]:[]),
              {key:"signout",label:"Sign out",cap:12,disabled:busy||makingAvatar,onPick:()=>{onBack?.();logout().catch(e=>say(readable(e)));}},
            ]}/>
          {message&&<p role="status" className="cl-error">{message}</p>}
        </div>
      </div>
      <Hint><span><b>↑↓</b> Choose</span><span><b>Enter</b> Confirm</span></Hint>
    </Arriving>}
    {joined&&snap&&<TopBar playing={!!me&&me.lives>0} damage={damage} lives={me?.lives??0} bombs={me?.grenades??0} out={!!me?.koTime}
      status={(snap.phase==="result"?(snap.winner?label(snap.players.find(p=>p.id===snap.winner))+" wins":"Draw"):
        snap.phase==="countdown"?status+" "+countdown:me?.lives?status:"Spectating")+" · "+snap.players.length+"/8"}
      findMe={full&&camera.manual} onFindMe={()=>{camera.follow();frame.current?.focus({preventScroll:true});}}
      menuRef={helpButton} onMenu={()=>{release();setHelp(true);}}/>}
    {joined&&banner&&<FightBanner key={banner.at} kind={banner.kind} onDone={()=>setBanner(null)}/>}
    {joined&&(message||mapNotice)&&<p className="notice" role="status">{message||mapNotice}</p>}
    {joined&&!help&&<div className="touch">{[["←","KeyA"],["→","KeyD"],["Drop","KeyS"],["Jump","KeyW"],["Fire","KeyJ"],["Bomb","KeyK"]].map(([name,key])=><button key={key} onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);control(key,true,"touch-"+e.pointerId);}} onPointerUp={e=>control(key,false,"touch-"+e.pointerId)} onLostPointerCapture={e=>control(key,false,"touch-"+e.pointerId)}>{name}</button>)}</div>}
    {joined&&help&&<GameMenu map={snap?.map} roomId={roomId} code={code} full={full} busy={busy}
      onResume={()=>{setHelp(false);frame.current?.focus();}} onLeave={()=>{setHelp(false);void leave();}}/>}
  </main>;
}

// How many world pixels one pixel of platform art takes, so that it lands on a
// whole number of screen pixels (about two world pixels at full size): at an odd
// scale the art would otherwise come out smeared, with its small details lost.
export function lipPixel(scale:number,ratio=typeof devicePixelRatio==="number"?devicePixelRatio:1){
  const device=scale*ratio;
  return device>0?Math.max(1,Math.round(2*device))/device:2;
}
