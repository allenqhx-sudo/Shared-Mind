// 在线测试台：输入网址或选本地文件，用新的网页读取管线生成 Playfield 房间地图，
// 再用游戏自己的渲染器画出来。点地图可以炸出弹坑。
import {useEffect,useRef,useState} from "react";
import {createRoot} from "react-dom/client";
import {PageWorld} from "../src/page-world";
import {importPageMap,importLocalPageMap} from "../src/daw-import.mjs";
import {pageViewport} from "../src/page-viewport.mjs";
import "../src/page-world.css";
import "./reader-board.css";

const phaseText:Record<string,string>={reading:"申请读取许可…",running:"在隐藏框架里运行网页…",static:"改用无脚本的静态副本…",layout:"生成地图（图片、字体、落脚点）…"};
const samples=[
  ["维基百科 · Moon","https://en.wikipedia.org/wiki/Moon"],
  ["MDN 熊文章","https://mdn.github.io/learning-area/accessibility/assessment-finished/index.html"],
  ["GitHub","https://github.com/"],
  ["Pinterest","https://www.pinterest.com/"],
  ["Hacker News","https://news.ycombinator.com/"],
];
type Result={map:any;partial?:boolean;scriptsRan?:boolean;fallback?:boolean;ms:number;local?:boolean;dropped?:any[]};

function App(){
  const [url,setUrl]=useState("");
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  const [error,setError]=useState("");
  const [result,setResult]=useState<Result|null>(null);
  const [craters,setCraters]=useState<{x:number;y:number;r:number}[]>([]);
  const [width,setWidth]=useState(1100);
  const stage=useRef<HTMLDivElement>(null);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>{
    const fit=()=>setWidth(stage.current?.clientWidth||1100);
    fit();addEventListener("resize",fit);return()=>removeEventListener("resize",fit);
  },[]);

  async function run(job:(signal:AbortSignal,onPhase:(p:string)=>void)=>Promise<Omit<Result,"ms">>){
    controller.current?.abort();
    const c=new AbortController();controller.current=c;
    setBusy(true);setError("");setResult(null);setCraters([]);
    const t0=performance.now();
    const tick=setInterval(()=>setStatus(s=>s.replace(/ \d+s$/,"")+" "+Math.round((performance.now()-t0)/1000)+"s"),1000);
    try{
      const r=await job(c.signal,p=>setStatus(phaseText[p]||p));
      setResult({...r,ms:performance.now()-t0});
      setWidth(stage.current?.clientWidth||1100);
      setStatus("");
    }catch(e:any){
      if(c.signal.aborted)return;
      setError((e?.message||String(e))+(e?.cause?" ("+String(e.cause?.message||e.cause).slice(0,200)+")":""));setStatus("");
    }finally{clearInterval(tick);if(controller.current===c){setBusy(false);controller.current=null;}}
  }
  const viewport=()=>pageViewport(window.innerWidth,window.innerHeight);
  const fromUrl=(value:string)=>run((signal,onPhase)=>importPageMap(value,{getIdToken:async()=>"board",viewport:viewport(),signal,onPhase}));
  const fromFile=(file:File)=>run(async signal=>({map:await importLocalPageMap(file,{viewport:viewport(),signal}),local:true}));

  const map=result?.map;
  const scale=Math.min(1,width/1100);
  const counts:Record<string,number>={};
  for(const n of map?.scene.nodes??[])counts[n.kind]=(counts[n.kind]||0)+1;
  const bytes=map?new Blob([JSON.stringify(map)]).size:0;

  return <main>
    <header>
      <h1>Playfield 网页读取测试台</h1>
      <p className="sub">和游戏用同一套导入代码：网页先在隐藏的沙箱框架里带脚本运行，逐字复制；不行再用无脚本副本。下面画的就是房间里玩家看到的地图。</p>
    </header>
    <form onSubmit={e=>{e.preventDefault();if(url.trim())fromUrl(url.trim());}}>
      <input type="text" inputMode="url" spellCheck={false} placeholder="粘贴任意公开网址，比如 en.wikipedia.org/wiki/Moon" value={url} onChange={e=>setUrl(e.target.value)} disabled={busy}/>
      <button className="go" disabled={busy||!url.trim()}>生成地图</button>
      {busy&&<button type="button" className="ghost" onClick={()=>{controller.current?.abort();setBusy(false);setStatus("");}}>取消</button>}
    </form>
    <div className="row">
      <span className="mute">试试：</span>
      {samples.map(([name,href])=><button key={href} type="button" className="chip" disabled={busy} onClick={()=>{setUrl(href);fromUrl(href);}}>{name}</button>)}
      <label className="chip file">本地文件…<input type="file" accept=".html,.htm,.webarchive" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)fromFile(f);e.target.value="";}}/></label>
    </div>
    {status&&<p className="status" role="status">{status}</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {map&&<section className="stats">
      <b>{map.title}</b>
      <span>{result!.local?"本地文件":result!.fallback?"静态副本":"实时脚本"}</span>
      <span>{counts.text||0} 段文字</span><span>{counts.box||0} 个方块</span><span>{counts.image||0} 处图片（{map.scene.images.length} 张）</span>
      <span>{map.scene.fonts?.length||0} 个字体</span><span>{map.tiles.length} 个落脚点</span>
      <span>{(bytes/1024).toFixed(0)} KB</span><span>{(result!.ms/1000).toFixed(1)} 秒</span>
      {result!.partial&&<span className="warn">只截取了页面的上半部分</span>}
      {!!result!.dropped?.length&&<details className="warn"><summary>去掉了 {result!.dropped!.length} 个房间不接受的元素</summary><pre id="dropped">{JSON.stringify(result!.dropped,null,1).slice(0,4000)}</pre></details>}
      <button type="button" className="ghost" onClick={()=>setCraters([])} disabled={!craters.length}>清除弹坑</button>
      <button type="button" className="ghost" onClick={()=>{
        const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(map)],{type:"application/json"}));
        a.download=map.id+".json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}}>下载地图 JSON</button>
    </section>}
    {map&&<p className="mute hint">点地图任意位置炸一个坑（半径和游戏里的炸弹一样）。细线框是游戏挑出来的落脚点。</p>}
    <div className="stage" ref={stage}>
      {map&&<div className="frame" style={{height:map.scene.height*scale}}>
        <div className="world" style={{width:1100,height:map.scene.height,transform:`scale(${scale})`}}
          onClick={e=>{const r=e.currentTarget.getBoundingClientRect();setCraters(c=>[...c,{x:(e.clientX-r.left)/scale,y:(e.clientY-r.top)/scale,r:85}]);}}>
          <PageWorld damagedGlyphs={[]} scene={map.scene} tiles={map.tiles} craters={craters} broken={[]} cameraY={0} viewHeight={map.scene.height}/>
        </div>
      </div>}
    </div>
  </main>;
}

createRoot(document.getElementById("root")!).render(<App/>);
