import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {embeddedFontBytes,fontFaceOptions,fontFileLimits,fontListFits,validFontBytes} from "./page-font-format.mjs";
import {loadDocumentFonts,mountSceneFonts,sceneFontStack} from "./page-fonts.mjs";
import {checkedScene} from "./room-scene.mjs";
const bearMap=JSON.parse(readFileSync(new URL("../editions/mdn-bears/map.json",import.meta.url)));
const tileIds=new Set(bearMap.tiles.map(tile=>tile.id));
const [existing]=bearMap.scene.fonts;
// A self-authored triangle glyph for ASCII A and its lossless WOFF container.
// The fixture does not depend on a font installed on the test machine.
const ttf=Buffer.from("AAEAAAAKAIAAAwAgT1MvMkU5RcUAAAEoAAAAYGNtYXAADACUAAABkAAAADRnbHlmBAY2AgAAAcwAAAAaaGVhZARRyfgAAACsAAAANmhoZWEHIgMiAAAA5AAAACRobXR4BAAAAAAAAYgAAAAGbG9jYQANAAAAAAHEAAAABm1heHAABAAFAAABCAAAACBuYW1lDC/UpgAAAegAAAC0cG9zdAAoAAAAAAKcAAAAJgABAAAAAQAA20hf8V8PPPUAAwQAAAAAANCdwwAAAAAA0J3DAAAAAAAEAAMAAAAAAwACAAAAAAAAAAEAAAMg/yAAAAQAAAAAAAQAAAEAAAAAAAAAAAAAAAAAAAABAAEAAAACAAMAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwQAAZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAAEEAQQMg/yAAAAMgAOAAAAAAAAAAAAAAAAAAAAAgAAAEAAAAAAAAAAAAAAIAAAADAAAAFAADAAEAAAAUAAQAIAAAAAQABAABAAAAQf//AAAAQf///8AAAQAAAAAAAAAAAA0AAAABAAAAAAQAAwAAAgAAMQEBAgACAAMA/QAAAAAAAAAGAE4AAQAAAAAAAQAOAAAAAQAAAAAAAgAHAA4AAQAAAAAABgANABUAAwABBAkAAQAcACIAAwABBAkAAgAOAD4AAwABBAkABgAaAExQbGF5ZmllbGQgVGVzdFJlZ3VsYXJQbGF5ZmllbGRUZXN0AFAAbABhAHkAZgBpAGUAbABkACAAVABlAHMAdABSAGUAZwB1AGwAYQByAFAAbABhAHkAZgBpAGUAbABkAFQAZQBzAHQAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAJAAA","base64");
const woff=Buffer.from("d09GRgABAAAAAAJwAAoAAAAAAsQAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAABPUy8yAAABYAAAAC0AAABgRTlFxWNtYXAAAAGYAAAAKQAAADQADACUZ2x5ZgAAAcwAAAAaAAAAGgQGNgJoZWFkAAAA9AAAADYAAAA2BFHJ+GhoZWEAAAEsAAAAHAAAACQHIgMiaG10eAAAAZAAAAAGAAAABgQAAABsb2NhAAABxAAAAAYAAAAGAA0AAG1heHAAAAFIAAAAFgAAACAABAAFbmFtZQAAAegAAAB3AAAAtAwv1KZwb3N0AAACYAAAAA8AAAAmACgAAAABAAAAAQAA20hf8V8PPPUAAwQAAAAAANCdwwAAAAAA0J3DAAAAAAAEAAMAAAAAAwACAAAAAAAAeJxjYGRgYFb4r8DAwMIAAkCSkQEVMAIAJtMBTnicY2BkYGBgYmBmANEgFhoAAAD5AAoAAHicY2BmYWCcwMDKwMJAGDAic+yBAEg5MjgyK/xXYGBgVmB4gKYeKAoAoZMEhgAAAAQAAAAAAAAAeJxjYGBgYmBgYAZiESDJCKZZGBSANAsQgviO//9DyP8HwHwGAFKXBp0AAAAAAAAAAA0AAAABAAAAAAQAAwAAAgAAMQEBAgACAAMA/QAAAAB4nG2KOwqEMBRFT3SITOF00wxTiAtxBTKIuIGAMQRS+SncvS8apvIW7517OYDmhyJG8TpvTEYh7WJNyZsc9XjK8qVOnInRJNZ8aLtg9snbMFaDXdbeui2Y+T/GjY6AYWfCY4VHKgahhZVevmM7jfnGTN4BJoscngB4nGNgYsAPQPIqAACeACkA","base64");
const descriptor={family:"Playfield Test",weight:100,weightMax:900,style:"italic",unicodeRange:"U+0020-007E, U+4??"};
const face=(bytes,mime)=>({...descriptor,data:"data:"+mime+";base64,"+bytes.toString("base64")});
const variable=face(ttf,"font/ttf"), alternate=face(woff,"font/woff");
const validate=fonts=>checkedScene({...bearMap.scene,fonts},tileIds).fonts;

test("preserves frozen WOFF2 rooms and accepts bounded TrueType, WOFF and variable descriptors",()=>{
  assert.deepEqual(validate(bearMap.scene.fonts),bearMap.scene.fonts);
  for(const source of [variable,alternate]){
    assert.deepEqual(validate([source]),[source]);
    assert.ok(embeddedFontBytes(source) instanceof Uint8Array);
  }
  assert.deepEqual(fontFaceOptions(existing),{weight:String(existing.weight),style:"normal"});
  assert.deepEqual(fontFaceOptions(variable),{weight:"100 900",style:"italic",unicodeRange:"U+0020-007E, U+4??"});
});

test("rejects false MIME, mismatched lengths, oversized and overlapping tables, invalid ranges or network values",()=>{
  const brokenTTF=Buffer.from(ttf);brokenTTF.writeUInt32BE(12,20);
  const brokenWOFF=Buffer.from(woff);brokenWOFF.writeUInt32BE(64,16);
  const brokenWOFF2=Buffer.from(existing.data.split(",")[1],"base64");brokenWOFF2.writeUInt32BE(0xffffffff,20);
  for(const invalid of [face(ttf,"font/woff"),face(woff,"font/ttf"),face(brokenTTF,"font/ttf"),
    face(brokenWOFF,"font/woff"),face(brokenWOFF2,"font/woff2"),{...variable,weightMax:80},
    {...variable,weight:100.5},{...variable,style:"url(fake)"},{...variable,unicodeRange:"U+100-0001"},
    {...variable,unicodeRange:"U+?2"},{...variable,unicodeRange:"U+110000"},{...variable,unicodeRange:"url(file)"},
    {...variable,data:"https://fonts.example.org/test.ttf"},{...variable,source:"unknown"}]){
    assert.equal(embeddedFontBytes(invalid),undefined);
    assert.throws(()=>validate([invalid]),/Invalid room map/);
  }
  assert.equal(validFontBytes(new Uint8Array(fontFileLimits.bytes+1),"font/ttf"),false);
  assert.equal(validFontBytes(ttf,"application/octet-stream"),false);
  const tooMany=Array.from({length:7},()=>existing);
  assert.equal(fontListFits(tooMany),false);
  const maxLegacy={...existing,data:"data:font/woff2;base64,"+"A".repeat(245000)};
  const legacy=Array.from({length:5},()=>maxLegacy);
  assert.equal(fontListFits(legacy),false);
  assert.equal(fontListFits(legacy,true),true);
  assert.equal(fontListFits(legacy.map(f=>({...f,weightMax:600})),true),false);
});

function fakeDocument(){
  const active=new Set(), registrations=[];
  class Face{
    constructor(family,bytes,options){
      assert.ok(bytes instanceof Uint8Array);
      this.family=family;this.options=options;
    }
    async load(){return this;}
  }
  return {doc:{defaultView:{FontFace:Face},fonts:{add(f){active.add(f);registrations.push(f);},delete:f=>active.delete(f),
    ready:Promise.resolve()}},registrations,active};
}

test("measurement and paint receive the same variable range, subset and style; room fonts are isolated and removed",async()=>{
  const {doc,registrations,active}=fakeDocument();
  const faces=[existing,variable,{...variable,data:"data:image/png;base64,AQ=="}];
  const used=await loadDocumentFonts(doc,faces);
  assert.deepEqual(used,[existing,variable]);
  assert.deepEqual(registrations.map(f=>f.family),used.map(f=>f.family));
  const scene={fonts:validate(used)},remove=mountSceneFonts(scene,doc);
  const paint=registrations.slice(2);
  assert.deepEqual(paint.map(({options:{display,...o}})=>o),used.map(fontFaceOptions));
  assert.ok(sceneFontStack(scene,{fontStack:["Playfield Test","sans-serif"]}).startsWith(paint[1].family));
  assert.notEqual(paint[1].family,variable.family);
  remove();assert.equal(active.size,2);
});

test("a stalled font cannot move or replace the frozen fallback after the layout deadline",async()=>{
  const {doc,registrations}=fakeDocument();
  const Base=doc.defaultView.FontFace;
  let finish;
  doc.defaultView.FontFace=class extends Base{
    load(){return this.family===variable.family?new Promise(resolve=>{finish=resolve;}):Promise.resolve(this);}
  };
  const used=await loadDocumentFonts(doc,[existing,variable],{timeoutMs:25});
  assert.deepEqual(used,[existing]);
  finish();
  await Promise.resolve();
  assert.deepEqual(registrations.map(f=>f.family),[existing.family]);
});
