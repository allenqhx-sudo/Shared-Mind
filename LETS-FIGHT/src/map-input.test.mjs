import test from "node:test";
import assert from "node:assert/strict";
import {pageImageBytes} from "./map-raster.mjs";
import {LOCAL_HTML_SOURCE,LOCAL_HTML_MAX_BYTES,localDocumentKind,readLocalHTML,
  embeddedRaster,embeddedImageCandidates,privateLocalElement,localScene} from "./map-input.mjs";

const file=(name,data,mime="text/html")=>new File([data],name,{type:mime});

test("local HTML and Safari archives use a single reserved origin and a bounded file reader",async()=>{
  const raw="<h1>Àlgunas islas</h1>";
  const f=file("my private folder - newsletter.HTM",raw);
  assert.equal(localDocumentKind(f),"html");
  assert.equal(localDocumentKind(file("notes.webarchive","bplist00")),"archive");
  assert.deepEqual(await readLocalHTML(f),{html:raw,styles:""});
  assert.equal(new URL(LOCAL_HTML_SOURCE).hostname,"local-file.invalid");
  assert.equal(LOCAL_HTML_MAX_BYTES,8*1024*1024);
  assert.throws(()=>localDocumentKind(file("capture.mhtml",raw)),/Choose an HTML file/);
  assert.throws(()=>localDocumentKind(file("empty.html","")),/file is empty/);
  assert.throws(()=>localDocumentKind({name:"huge.html",size:LOCAL_HTML_MAX_BYTES+1,arrayBuffer(){throw Error("unread");}}),/8 MiB/);
  await assert.rejects(readLocalHTML(file("picture.html","%PDF data")),/No HTML was found/);
  await assert.rejects(readLocalHTML(file("corrupt.html","<p>\0data</p>")),/No HTML was found/);
});

test("offline HTML honors BOM and supported legacy character declarations",async()=>{
  const html='<meta charset="windows-1252"><h1>Café</h1>';
  const decoded=await readLocalHTML(file("report.html",Uint8Array.from(html,c=>c.charCodeAt(0))));
  assert.equal(decoded.html,html);
  const utf16=Buffer.concat([Buffer.from([255,254]),Buffer.from("<h1>星图</h1>","utf16le")]);
  assert.equal((await readLocalHTML(file("stars.htm",utf16))).html,"<h1>星图</h1>");
});

test("only supported inline raster candidates enter the offline decoder",()=>{
  const png="data:image/png;base64,AQID",jpg="data:image/jpeg;base64,AgME",webp="data:image/webp;base64,BAUG";
  const el=(localName,attrs)=>({localName,getAttribute:k=>attrs[k]??null,media:attrs.media,type:attrs.type});
  const img=el("img",{src:"https://host.example/tracker","data-src":webp,srcset:"https://host.example/tracker 2x, "+jpg+" 1x"});
  img.parentElement={localName:"picture",children:[el("source",{media:"print",srcset:"https://other.example/image"}),
    el("source",{media:"screen",srcset:png+" 2x"}),img]};
  assert.deepEqual(embeddedImageCandidates(img,m=>m==="screen"),[{url:png,density:2},{url:jpg,density:1},{url:webp,density:1}]);
  assert.deepEqual(embeddedRaster(png),{mime:"image/png",bytes:new Uint8Array([1,2,3])});
  for(const ref of ["data:image/svg+xml;base64,AAA=","data:text/html;base64,AAA=","https://site/image","file:///Users/a.jpg",
    "data:image/png;base64,@@@@","data:image/png;base64,"+"a".repeat(4*Math.ceil(pageImageBytes/3)+4)])assert.equal(embeddedRaster(ref),undefined);
});

test("private/editor markers and hidden form controls can be removed before reading their contents",()=>{
  function el(localName,attrs={}){
    return {localName,type:attrs.type,hidden:"hidden" in attrs,classList:(attrs.class||"").split(" ").filter(Boolean),
      hasAttribute:k=>k in attrs,getAttribute:k=>attrs[k]??null};
  }
  for(const attrs of [{hidden:""},{inert:""},{"aria-hidden":"TRUE"},{"data-private":"yes"},{"data-sensitive":""},{class:"foo sr-only"}])
    assert.ok(privateLocalElement(el("span",attrs)));
  assert.ok(privateLocalElement(el("input",{type:"hidden"})));
  assert.ok(!privateLocalElement(el("article",{class:"report"})));
});

test("clipped source strings and unused image payloads are omitted from local maps",()=>{
  const input={version:2,images:["hidden-image","visible-image"],nodes:[
    {kind:"text",tag:"p",text:"private hidden suffix",clip:[0,80,0,0]},
    {kind:"text",tag:"h1",text:"Coast"},
    {kind:"image",tag:"img",image:1}
  ]};
  const cleaned=localScene(input);
  assert.deepEqual(cleaned.images,["visible-image"]);assert.equal(cleaned.nodes.at(-1).image,0);
  assert.doesNotMatch(JSON.stringify(cleaned),/hidden|private/);
});
