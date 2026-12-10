import test from "node:test";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";
import {EDITION_URL} from "./default-edition.mjs";

// Exercise the same import decision used by the Join button, with only the
// page reader replaced. The tests need neither a live site nor Firebase.
const bundle=await build({
  stdin:{contents:'export {prepareEntryMap} from "./arena.tsx"',resolveDir:fileURLToPath(new URL("./",import.meta.url))},
  bundle:true,write:false,platform:"node",format:"esm",jsx:"automatic",
  plugins:[{name:"test-reader",setup(b){
    b.onResolve({filter:/^react\/jsx-runtime$/},a=>({path:import.meta.resolve(a.path),external:true}));
    b.onResolve({filter:/^\.\/daw-import\.mjs$/},a=>({path:a.path,namespace:"fixture"}));
    b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:
      'export const importPageMap=(...args)=>globalThis.entryTestReader.page(...args),importLocalPageMap=(...args)=>globalThis.entryTestReader.file(...args);'}));
    b.onResolve({filter:/.*/},args=>args.importer.endsWith("/arena.tsx")&&!["./default-edition.mjs","./public-map-url.mjs"].includes(args.path)?
      {path:args.path,external:true,sideEffects:false}:undefined);
  }}]
});
const {prepareEntryMap}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const viewport={width:1440,height:900};
const source="https://www.example.org/article";

test("every pasted URL is read again; only a matching result can reuse the proposed room ID",async t=>{
  const calls=[];
  const controller=new AbortController();
  const options={viewport,getIdToken:async()=>"signed-in",signal:controller.signal,onPhase(){}};
  const results=[
    {map:{id:"static-map"},partial:false,fallback:true,scriptsRan:false},
    {map:{id:"live-map"},partial:true,fallback:false,scriptsRan:true},
    {map:{id:"live-map"},partial:false,fallback:false,scriptsRan:true}
  ];
  globalThis.entryTestReader={async page(input,opts){
    assert.strictEqual(opts.signal,controller.signal);
    assert.deepEqual(opts.viewport,viewport);
    assert.equal(await opts.getIdToken(),"signed-in");
    calls.push(input);
    return results.shift();
  }};
  t.after(()=>delete globalThis.entryTestReader);
  const old=await prepareEntryMap(source,null,options);
  const updated=await prepareEntryMap(source,old,options);
  const retry=await prepareEntryMap(source,updated,options);
  assert.equal(old.fallback,true);
  assert.notEqual(old.id,updated.id);
  assert.equal(updated.fallback,false);
  assert.equal(updated.partial,true);
  assert.equal(updated.id,retry.id);
  assert.equal(retry.partial,false);
  assert.deepEqual(calls,[source,source,source]);
});

test("the bundled edition goes through the same page reader and source refusals end URL imports",async t=>{
  const options={viewport,getIdToken:async()=>"signed-in",signal:new AbortController().signal,onPhase(){}};
  const reads=[];
  const refusal=Object.assign(Error("Access restricted"),{status:403,code:"source_denied"});
  globalThis.entryTestReader={page(input){
    reads.push(input);
    if(input!==EDITION_URL)throw refusal;
    return {map:{id:"bundled-map"},partial:false,fallback:false,scriptsRan:true};
  }};
  t.after(()=>delete globalThis.entryTestReader);
  assert.equal((await prepareEntryMap(EDITION_URL+"?utm_source=class#top",null,options)).map.id,"bundled-map");
  await assert.rejects(prepareEntryMap(source,null,options),e=>e===refusal);
  assert.deepEqual(reads,[EDITION_URL,source]);
});

test("a cancelled URL result cannot enter a room and local files only reparse when the selection changes",async t=>{
  const c=new AbortController(),files=[];
  const options={viewport,getIdToken:async()=>"signed-in",signal:c.signal,onPhase(){}};
  globalThis.entryTestReader={
    page(){c.abort();return {map:{id:"late"},partial:false,fallback:false};},
    file(f){files.push(f);return {id:"file-map"};}
  };
  t.after(()=>delete globalThis.entryTestReader);
  await assert.rejects(prepareEntryMap(source,null,options),{name:"AbortError"});
  const file={name:"page.html"},second={name:"page.html"};
  const fileOptions={...options,signal:new AbortController().signal};
  const first=await prepareEntryMap(file,null,fileOptions);
  const retry=await prepareEntryMap(file,first,fileOptions);
  const replacement=await prepareEntryMap(second,retry,fileOptions);
  assert.strictEqual(first.map,retry.map);
  assert.equal(first.id,retry.id);
  assert.notEqual(first.id,replacement.id);
  assert.equal(first.fallback,false);
  assert.deepEqual(files,[file,second]);
});

test("every URL import re-reads the page and reuses a room ID only for the same map",async t=>{
  const calls=[];
  const options={viewport,getIdToken:async()=>"signed-in",signal:new AbortController().signal,onPhase(){}};
  globalThis.entryTestReader={page(input,opts){
    calls.push(input);
    assert.equal("scriptPreview" in opts,false,"there is no script switch any more");
    return {map:{id:"identical-map"},scriptsRan:true,partial:false,fallback:false};
  }};
  t.after(()=>delete globalThis.entryTestReader);
  const first=await prepareEntryMap(source,null,options);
  const retry=await prepareEntryMap(source,first,options);
  assert.equal(retry.id,first.id);
  assert.deepEqual(calls,[source,source]);
  assert.equal("scriptPreview" in first,false);
});

test("a static copy is reported as such",async t=>{
  const options={viewport,getIdToken:async()=>"signed-in",signal:new AbortController().signal,onPhase(){}};
  globalThis.entryTestReader={page(input){
    assert.equal(input,source);
    return {map:{id:"static"},scriptsRan:false,fallback:true,partial:false};
  }};
  t.after(()=>delete globalThis.entryTestReader);
  const result=await prepareEntryMap(source,null,options);
  assert.equal(result.fallback,true);
});
