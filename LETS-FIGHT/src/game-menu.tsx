import {useState} from "react";
import {keycap,heartIcon,cells,gunIcon,bombIcon} from "../game/menu-art.mjs";
import {DAMAGE_LIMIT,PISTOL_DAMAGE,GRENADE_DAMAGE} from "../game/arena.mjs";
import {PixelCanvas,UI_PX} from "./pixel-ui";
import {CutTitle,Sub,Card,CardInput,CollageMenu,Hint,useScreenSize,useOpening,useSoundSettings,Volumes,type Item} from "./collage-ui";
import {setSound,setMusicOn} from "./sound.mjs";
import {roomInvite} from "./map-entry";
import type {WebMap} from "./platforms";

const KEYS:[string,string,string?][]=[["AD","Move"],["W","Jump","twice to double-jump"],["S","Drop through"],["J","Fire"],["K","Throw a bomb"]];
const caps=Object.fromEntries([..."ADWSJK"].map(k=>[k,keycap(k)]));
const icons={heart:heartIcon(),cells:cells(6),gun:gunIcon(),bomb:bombIcon()};

// The pause menu, over the dimmed game: PAUSE and the map's name, a menu (resume,
// copy the invite link, leave), and cards with the controls and the rules.
type Props={map?:WebMap;roomId:string|null;code?:string|null;full:boolean;busy:boolean;onResume:()=>void;onLeave:()=>void};
export function GameMenu({map,roomId,code,full,busy,onResume,onLeave}:Props){
  const {px}=useScreenSize(),opening=useOpening();
  const [copied,setCopied]=useState(false),[manual,setManual]=useState(false),[codeCopied,setCodeCopied]=useState(false),sound=useSoundSettings();
  const invite=map&&roomId?roomInvite(map,roomId):null;
  async function copy(){
    if(!invite)return;
    try{await navigator.clipboard.writeText(invite.url);setCopied(true);setTimeout(()=>setCopied(false),1800);}
    catch{setManual(true);}
  }
  const items:Item[]=[{key:"resume",label:"Resume",cap:22,onPick:onResume}];
  // the room code first: five digits others can type on their player screen
  if(code)items.push({key:"code",label:codeCopied?"Code copied!":"Room code "+code,name:"Copy the room code "+code.split("").join(" "),cap:12,live:true,
    onPick:()=>{navigator.clipboard.writeText(code).then(()=>{setCodeCopied(true);setTimeout(()=>setCodeCopied(false),1800);}).catch(()=>{});}});
  if(invite)items.push({key:"copy",label:copied?"Link copied!":"Copy invite link",cap:12,live:true,onPick:()=>void copy()});
  if(invite?.rebuild)items.push({key:"full",label:"Room with the full page",name:"Create a room with the full page",cap:12,onPick:()=>{window.open(invite.rebuild,"_blank","noopener");}});
  items.push({key:"sound",label:sound.sound?"Sound: on":"Sound: off",cap:12,onPick:()=>setSound(!sound.sound)});
  items.push({key:"music",label:sound.music?"Music: on":"Music: off",cap:12,onPick:()=>setMusicOn(!sound.music)});
  items.push({key:"leave",label:"Leave room",cap:12,disabled:busy,onPick:onLeave});
  return <div className={"cl-screen"+opening} role="dialog" aria-modal="true" aria-label="Game menu">
    <div className="cl-dim"/>
    <div className="cl-layout">
      <div className="cl-left">
        <CutTitle text="PAUSE" cap={px>1?30:22} seed={5} px={px}/>
        {invite&&<Sub>{invite.href?<a href={invite.href} target="_blank" rel="noreferrer" className="cl-map-link">{invite.title}</a>:invite.title}</Sub>}
        <CollageMenu px={px} label="Game menu" items={items} autoFocus/>
        {code&&<Card head="ROOM CODE"><div className="cl-room-code" aria-label={"Room code "+code.split("").join(" ")}>{code}</div>
          <p className="cl-note">Friends type this on their player screen to join.</p></Card>}
        {manual&&invite&&<Card head="INVITE LINK"><label><span className="sr-only">Invite link</span><CardInput readOnly value={invite.url} autoFocus onFocus={e=>e.currentTarget.select()}/></label></Card>}
      </div>
      <div className="cl-cards">
        <Card head="CONTROLS"><div className="cl-keys">
          {KEYS.map(([keys,what,more])=><div key={keys}>
            {[...keys].map(k=><PixelCanvas key={k} grid={caps[k]} label={k}/>)}
            <span>{what}{more&&<small> · {more}</small>}</span>
          </div>)}
          {full&&<div><span>Scroll to explore the page</span></div>}
        </div></Card>
        <Card head="HEALTH"><div className="cl-health">
          <span><PixelCanvas grid={icons.heart}/><PixelCanvas grid={icons.cells} label={DAMAGE_LIMIT+" health cells"}/></span>
          <span><PixelCanvas grid={icons.gun} px={UI_PX*2}/><b>−{PISTOL_DAMAGE}</b> pistol hit</span>
          <span><PixelCanvas grid={icons.bomb} px={UI_PX*2}/><b>−{GRENADE_DAMAGE}</b> bomb, yours too</span>
        </div></Card>
        <Card head="VOLUME"><Volumes className="cl-volumes cl-volumes-card"/></Card>
        <Card head="BOMBS">A bomb goes off after about a second, blows a hole in the page and sends nearby players flying.
          Lose every cell during a fight and you're knocked out and lose a life.</Card>
      </div>
    </div>
    <Hint><span><b>Esc</b> Resume</span><span><b>Enter</b> Confirm</span><span><b>M</b> Mute</span></Hint>
  </div>;
}
