import {useRef,type KeyboardEvent} from "react";
import {PixelButton} from "./pixel-ui";
import {Lava,GameTitle,StarCorners,Hint,SoundSwitch,useScreenSize,useOpening} from "./collage-ui";
import {play} from "./sound.mjs";

// The first screen: LET'S FIGHT! over the lava dungeon, and a black START GAME plate
// lettered like the MENU button. Up and down move between the buttons.
export function TitleScreen({onStart,signedAs,onSignOut}:{onStart:()=>void;signedAs?:string|null;onSignOut?:()=>void}){
  const {w,h,px}=useScreenSize();
  const menu=useRef<HTMLDivElement>(null),opening=useOpening();
  const move=(e:KeyboardEvent)=>{
    if(e.key!=="ArrowDown"&&e.key!=="ArrowUp")return;
    e.preventDefault();
    const buttons=[...menu.current?.querySelectorAll("button")??[]],i=buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(i+(e.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length]?.focus();
    play("move");
  };
  return <div className={"cl-screen"+opening}>
    <Lava/>
    <StarCorners width={w} height={h}/>
    <div className="cl-start">
      <GameTitle px={px} width={w}/>
      <div className="cl-start-menu" ref={menu} onKeyDown={move}>
        <PixelButton label="Start game" cap={px>1?15:12} autoFocus onPress={onStart}/>
        {onSignOut&&<PixelButton label="Sign out" cap={px>1?9:8} className="small" onPress={onSignOut}/>}
      </div>
    </div>
    <SoundSwitch/>
    {signedAs&&<p className="cl-who">Signed in as {signedAs}</p>}
    <Hint><span><b>↑↓</b> Choose</span><span><b>Enter</b> Confirm</span><span><b>M</b> Mute</span></Hint>
  </div>;
}
