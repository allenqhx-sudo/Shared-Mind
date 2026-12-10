// Test page for the page reader: imports a website or file the same way the
// game does, then paints the resulting room scene with the game's renderer.
import {createRoot} from "react-dom/client";
import {PageWorld} from "../src/page-world";
import {importPageMap,importLocalPageMap} from "../src/daw-import.mjs";
import {checkedMap} from "../src/firebase-room.mjs";
import "../src/page-world.css";

declare global { interface Window { readerTest: unknown } }

window.readerTest={
  async url(input:string,viewport={width:1280,height:800}){
    const phases:string[]=[];
    const result=await importPageMap(input,{getIdToken:async()=>"test-token",viewport,signal:new AbortController().signal,onPhase:(p:string)=>phases.push(p)});
    checkedMap(result.map);
    return {...result,phases};
  },
  async file(name:string,html:string,viewport={width:1280,height:800}){
    const file=new File([html],name,{type:"text/html"});
    const map=await importLocalPageMap(file,{viewport,signal:new AbortController().signal});
    checkedMap(map);
    return {map};
  },
  render(map:any){
    let host=document.getElementById("world");
    if(!host){host=document.createElement("div");host.id="world";document.body.append(host);}
    host.style.cssText="position:relative;width:1100px;height:"+map.scene.height+"px";
    createRoot(host).render(<PageWorld damagedGlyphs={[]} scene={map.scene} tiles={map.tiles} craters={[]} broken={[]} cameraY={0} viewHeight={map.scene.height}/>);
  },
};
