import test from "node:test";
import assert from "node:assert/strict";
import {claimCode,isRoomCode,CODE_STALE_MS} from "./firebase-room.mjs";
import {fileURLToPath} from "node:url";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {build} from "esbuild";

const A="1bbe14b3-fb9c-4364-8bfb-474450450c5f",B="2ccf14b3-fb9c-4364-8bfb-474450450c5f";
test("a room code is five digits, not starting with 0",()=>{
  for(const ok of ["10000","48213","99999"])assert.ok(isRoomCode(ok));
  for(const bad of ["01234","1234","123456","12a45","",null,12345])assert.ok(!isRoomCode(bad));
});
test("a code can be taken when free, kept by its own room, and reused only after a week unused",()=>{
  const t=1e12;
  assert.deepEqual(claimCode(null,A,t),{room:A,at:t});
  assert.deepEqual(claimCode({room:A,at:t-5},A,t),{room:A,at:t},"its own room refreshes it");
  assert.equal(claimCode({room:B,at:t-1000},A,t),undefined,"another room's code is left alone");
  assert.deepEqual(claimCode({room:B,at:t-CODE_STALE_MS-1},A,t),{room:A,at:t},"a code unused for a week is free again");
});

const bundle=await build({
  entryPoints:[fileURLToPath(new URL("./map-entry.tsx",import.meta.url))],
  bundle:true,write:false,platform:"node",format:"esm",jsx:"automatic",loader:{".css":"empty"},
  plugins:[{name:"shared-react",setup(b){b.onResolve({filter:/^react(?:\/|$)/},a=>({path:import.meta.resolve(a.path),external:true}));}}]
});
const {MapEntry}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
test("the player screen has a box for a room code and a Join with code item",()=>{
  const props={initialUrl:"",roomId:null,busy:false,locked:false,busyLabel:"",opening:null,focusUrl:false,error:"",onEdit(){},onJoin(){},onPublic(){}};
  const html=renderToStaticMarkup(createElement(MapEntry,{...props,onCode(){}}));
  assert.match(html,/ROOM CODE/);
  assert.match(html,/inputMode="numeric"|inputmode="numeric"/);
  assert.match(html,/Join a room with its 5-digit code/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(MapEntry,props)),/ROOM CODE/);
});
