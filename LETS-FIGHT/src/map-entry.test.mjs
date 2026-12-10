import test from "node:test";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {build} from "esbuild";
import {DEFAULT_ROOM_ID,PREVIOUS_BEAR_ROOM_ID} from "./default-edition.mjs";
import {SCRIPT_DEMO_URL} from "./script-demo.mjs";
import {LOCAL_HTML_SOURCE} from "./map-input.mjs";

const bundle=await build({
  entryPoints:[fileURLToPath(new URL("./map-entry.tsx",import.meta.url))],
  bundle:true,write:false,platform:"node",format:"esm",jsx:"automatic",loader:{".css":"empty"},
  plugins:[{name:"shared-react",setup(b){
    b.onResolve({filter:/^react(?:\/|$)/},a=>({path:import.meta.resolve(a.path),external:true}));
  }}]
});
const {MapEntry,RoomInvite,importAttemptResult,readMapDraft,setRoomInAddress}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const view=extra=>renderToStaticMarkup(createElement(MapEntry,{
  initialUrl:"",roomId:null,busy:false,locked:false,busyLabel:"",opening:null,focusUrl:false,error:"",
  ...extra
}));

test("a personal webpage and a local file are immediately available on every public and invitation entry",()=>{
  for(const id of [null,DEFAULT_ROOM_ID,PREVIOUS_BEAR_ROOM_ID,"1bbe14b3-fb9c-4364-8bfb-474450450c5f"]){
    const html=view({roomId:id});
    assert.match(html,/Website URL<\/span><input[^>]+inputMode="url"/i);
    assert.match(html,/Play this website/);
    assert.match(html,/Choose your own web page file \(an HTML file or Safari web archive\)/);
    assert.match(html,/type="file"[^>]+\.webarchive/);
    if(id===null||id===DEFAULT_ROOM_ID||id===PREVIOUS_BEAR_ROOM_ID){
      assert.match(html,/Play a local web page \(the built-in bear page\)/);
      assert.doesNotMatch(html,/Try the bear map|Join this room|Back to public lobby/);
    }else{
      assert.match(html,/Join this room/);
      assert.doesNotMatch(html,/built-in bear page/);
      assert.ok(html.indexOf("Join this room")<html.indexOf("Website URL"));
    }
  }
});

test("URL entry keeps the single import action for both general and curated pages",()=>{
  for(const url of ["https://museum.university.edu/exhibits","https://en.wikipedia.org/wiki/Termite"]){
    const html=view({initialUrl:url});
    assert.match(html,/Play this website/);
    assert.doesNotMatch(html,/Cloudflare|cloud browser/);
  }
});

test("URL retries preserve the address and feedback, and only the chosen action announces progress",()=>{
  const error=view({initialUrl:"https://example.org/my-page",error:"This page is not public."});
  assert.match(error,/value="https:\/\/example\.org\/my-page"/);
  assert.match(error,/<p role="alert" class="cl-error">This page is not public.<\/p>/);
  const creating=view({busy:true,opening:"map",busyLabel:"Creating room…"});
  assert.equal(creating.split("Creating room…").length,2);
  assert.match(creating,/Play a local web page/);
  assert.match(creating,/Choose your own web page file/);
  assert.ok([...creating.matchAll(/<(?:button|input)\b[^>]*>/g)].every(([tag])=>tag.includes("disabled")));
  const joining=view({busy:true,opening:"room",busyLabel:"Joining the room…",roomId:"1bbe14b3-fb9c-4364-8bfb-474450450c5f"});
  assert.match(joining,/Play this website/);
  assert.equal(joining.split("Joining the room…").length,2);
});

test("the address form offers cancellation only during an active import",()=>{
  const cancelButton=/<button[^>]*><span class="sr-only">Cancel import<\/span><\/button>/;
  const rendering=view({busy:true,opening:"map",busyLabel:"Rendering in your browser…",onCancelImport(){}});
  assert.match(rendering,/Rendering in your browser…/);
  assert.match(rendering,cancelButton);
  assert.doesNotMatch(rendering.match(cancelButton)[0],/disabled/);
  assert.doesNotMatch(view({busy:true,opening:"map",busyLabel:"Creating room…"}),cancelButton);
  assert.doesNotMatch(view({busy:true,opening:"room",onCancelImport(){}}),cancelButton);
});

test("only the affected normalized URL is paused and its clock unlocks manual retry at the deadline",t=>{
  let now=1_000_000;
  t.mock.method(Date,"now",()=>now);
  const waits=new Map([["https://example.org/page",{until:now+61_000,code:"source_rate_limited"}]]);
  const original=()=>view({initialUrl:"example.org/page?utm_source=game#top",waits});
  // A button's accessible name: its text with any decoration left out.
  const button=(html,name)=>[...html.matchAll(/(<button\b[^>]*>)(.*?)<\/button>/gs)].find(m=>m[2].replace(/<span[^>]*aria-hidden="true"[^>]*><\/span>|<canvas[^>]*><\/canvas>|<\/?span[^>]*>/g,"").trim()===name)?.[1];
  const initial=original();
  assert.match(initial,/This website is temporarily limiting requests/);
  assert.match(initial,/role="timer" aria-live="off">1m 1s/);
  assert.match(button(initial,"Play this website"),/disabled/);
  for(const label of ["Play a local web page (the built-in bear page)","Choose your own web page file (an HTML file or Safari web archive)"])assert.doesNotMatch(button(initial,label),/disabled/);
  const other=view({initialUrl:"https://example.org/other",waits});
  assert.doesNotMatch(other,/role="timer"|Retry this URL/);
  assert.doesNotMatch(button(other,"Play this website"),/disabled/);
  now+=60_999;
  assert.match(original(),/role="timer" aria-live="off">1s/);
  now+=1;
  const ready=original();
  assert.match(ready,/You can retry this URL now/);
  assert.doesNotMatch(ready,/role="timer"|61s/);
  assert.doesNotMatch(button(ready,"Retry this URL"),/disabled/);
});

test("a second manual attempt that is still limited offers the file path and starts a new wait only for that URL",t=>{
  let now=400_000;
  t.mock.method(Date,"now",()=>now);
  const a="https://example.org/a",b="https://example.org/b";
  const limit={code:"source_rate_limited",retryAfterSeconds:3};
  let waits=importAttemptResult(new Map(),a,limit);
  const draw=address=>view({initialUrl:address,waits});
  assert.doesNotMatch(draw(a),/The retry was also rate limited/);
  now+=3000;
  assert.match(draw(a),/You can retry this URL now/);
  waits=importAttemptResult(waits,b,limit);
  waits=importAttemptResult(waits,a,{code:"source_rate_limited",retryAfterSeconds:12});
  assert.match(draw(a),/This website is temporarily limiting requests/);
  assert.match(draw(a),/The retry was also rate limited/);
  assert.match(draw(a),/Save the page/);
  assert.match(draw(a),/role="timer" aria-live="off">12s/);
  assert.doesNotMatch(draw(b),/The retry was also rate limited/);
  now+=12_000;
  const retry=draw(a);
  assert.match(retry,/You can retry this URL now/);
  assert.doesNotMatch(retry,/role="timer"/);
  waits=importAttemptResult(waits,a);
  assert.doesNotMatch(draw(a),/Retry this URL|request limit|rate limit/);
  waits=importAttemptResult(waits,a,{code:"reader_rate_limited"});
  assert.match(draw(a),/Page imports have reached the game’s request limit/);
  assert.match(draw(a),/No retry time was provided/);
  assert.doesNotMatch(draw(a),/role="timer"|The retry was also rate limited/);
  waits=importAttemptResult(waits,a,{code:"source_rate_limited",message:"This page asked us to wait.",retryAfterSeconds:4});
  assert.match(draw(a),/This page asked us to wait/);
  assert.match(draw(a),/role="timer" aria-live="off">4s/);
});

test("local HTML rooms show a plain map title, while URL rooms keep their original source link",()=>{
  const previous=globalThis.window;
  try{
    globalThis.window={location:{href:"https://game.example/play?room=abc"}};
    const room=source=>renderToStaticMarkup(createElement(RoomInvite,{map:{title:"夜间温室",source,scene:{version:2}},roomId:"abc"}));
    const local=room(LOCAL_HTML_SOURCE);
    assert.match(local,/夜间温室/);
    assert.match(local,/Copy invite link/);
    assert.doesNotMatch(local,/<a |local-file\.invalid/);
    assert.match(room("https://example.org/garden"),/href="https:\/\/example\.org\/garden"/);
  }finally{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}
});

test("the URL form has no Script preview switch; the script demo still opens from its link",()=>{
  const ordinary=view({});
  assert.doesNotMatch(ordinary,/type="checkbox"|Script preview|Try the script demo/);
  const demo=view({initialUrl:SCRIPT_DEMO_URL});
  assert.ok(demo.includes('value="'+SCRIPT_DEMO_URL+'"'));
  assert.match(demo,/Play demo/);
});

test("demo links prefill the source; room invitations open the room directly",()=>{
  const previous=globalThis.window;
  const location=new URL("https://game.example/?import=script&demo=1&lang=en");
  try{
    globalThis.window={location,history:{replaceState(_state,_title,url){location.href=url.href;}}};
    assert.equal(readMapDraft(),SCRIPT_DEMO_URL);
    location.hash=new URLSearchParams({map:"https://example.org/art"}).toString();
    assert.equal(readMapDraft(),"https://example.org/art");
    location.searchParams.set("room","invited");
    assert.equal(readMapDraft(),"");
    setRoomInAddress("invited");
    assert.equal(location.href,"https://game.example/?lang=en&room=invited");
  }finally{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}
});
