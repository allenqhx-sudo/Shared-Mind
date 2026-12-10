import test from "node:test";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {checkedScene,fullPageLimits} from "./room-scene.mjs";

const tileIds=new Set(["web-1"]);
const headline={
  kind:"text",tag:"h1",x:0,y:65000,w:680,h:75,text:"Lunar Arcade",color:"#111111",
  size:144,family:"sans-serif",weight:950,spacing:-6.3,tileId:"web-1"
};
const page={
  version:2,width:1100,height:65535,scale:1,offsetX:0,offsetY:0,background:"#eeeeee",nodes:[headline],images:[]
};

test("a full-page room preserves deep DOM coordinates and the original headline typography",()=>{
  const scene=checkedScene(page,tileIds);
  assert.deepEqual(scene,page);
  assert.ok(Object.isFrozen(scene.nodes[0]));
  assert.equal(checkedScene({...page,contentWidth:1085},tileIds).contentWidth,1085);
  for(const invalid of [{contentWidth:0},{contentWidth:1101},{contentWidth:1084.5},{height:579},{height:65536},{scale:1.1},{offsetY:-1},
    {nodes:Array(fullPageLimits.maxNodes+1).fill(headline)},{nodes:[{...headline,y:Infinity}]},
    {nodes:[{...headline,weight:1001}]},{nodes:[{...headline,spacing:-33}]}]){
    assert.throws(()=>checkedScene({...page,...invalid},tileIds),/Invalid room map/);
  }
});

test("legacy scene records retain the cropped coordinate frame and their original limits",()=>{
  const node={...headline,y:36,size:80,weight:900,spacing:-4};
  const previous={...page,version:1,height:2000,scale:.72,offsetX:-31,offsetY:-480,nodes:[node]};
  assert.deepEqual(checkedScene(previous,tileIds),previous);
  for(const invalid of [{height:16001},{nodes:[{...node,weight:950}]},{nodes:[{...node,y:65000}]}]){
    assert.throws(()=>checkedScene({...previous,...invalid},tileIds),/Invalid room map/);
  }
});

test("freezes grapheme offsets without splitting surrogate pairs or reversing RTL storage",()=>{
  const node={...headline,text:"ב🙂á",dir:"rtl",w:24,glyphs:[1,17,24,3,6,17,5,0,6]};
  const validate=patch=>checkedScene({...page,nodes:[{...node,...patch}]},tileIds).nodes[0];
  assert.deepEqual(validate({}),node);
  assert.ok(Object.isFrozen(validate({}).glyphs));
  for(const glyphs of [[1,17,24,2,6,17,5,0,6],[1,17,24],[5,0,25],[5,6,3],[1,0,7,1,8,12,5,12,18],[5,0]]){
    assert.throws(()=>validate({glyphs}),/Invalid room map/);
  }
  assert.equal(validate({glyphs:undefined}).glyphs,undefined);
});

test("accepts only bounded presentation fields and WOFF2 font descriptors",()=>{
  const run={...headline,fontStack:["Sonsie One","serif"],shadow:[2,2,10,"#000000"]};
  const audio={kind:"box",tag:"div",x:2,y:5,w:500,h:54,control:"audio"};
  const marker={kind:"box",tag:"li",x:10,y:10,w:4,h:12,marker:{
    type:"disc",size:16,weight:400,lineHeight:24,color:"#111111",fontStack:["serif"]}};
  const restored=checkedScene({...page,nodes:[run,audio,marker],fonts:[]},tileIds);
  assert.deepEqual(restored.nodes,[run,audio,marker]);
  const check=props=>checkedScene({...page,...props},tileIds);
  for(const invalid of [{nodes:[{...run,fontStack:["url(https://example.test)"]}]},
    {nodes:[{...run,shadow:[0,0,65,"#000000"]}]},{nodes:[{...audio,control:"iframe"}]},
    {fonts:[{family:"Sonsie One",weight:400,style:"normal",data:"data:font/woff2;base64,PHN2Zz48L3N2Zz4="}]}]){
    assert.throws(()=>check(invalid),/Invalid room map/);
  }
});

test("full-page box, image and text paint accept only four bounded pixel insets",()=>{
  const uri="data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
  const image={kind:"image",tag:"img",x:20,y:300,w:160,h:75,image:0,fit:"cover",position:"25% 75%",alt:""};
  const clip=[2.25,30,3.5,0];
  const read=(node,version=2)=>checkedScene({...page,version,height:2000,images:[uri],nodes:[node]},tileIds).nodes[0];
  const box={kind:"box",tag:"div",x:0,y:0,w:160,h:75,bg:"#111111"};
  for(const node of [{...headline,x:16,y:230,w:160,size:40,weight:700,spacing:0},image,box]){
    assert.deepEqual(read(node),node,"old metadata needs no clip");
    const checked=read({...node,clip});
    assert.deepEqual(checked.clip,clip);
    assert.notEqual(checked.clip,clip);
    assert.ok(Object.isFrozen(checked.clip));
    assert.throws(()=>read({...node,clip},1),/Invalid room map/);
    for(const invalid of ["inset(2px)",null,{},[0,2,3],[0,2,3,4,5],[0,0,-1,0],[0,"30",0,0],
      [0,NaN,0,0],[0,Infinity,0,0],[0,100,0,60],[40,0,36,0],Array(4)]){
      assert.throws(()=>read({...node,clip:invalid}),/Invalid room map/);
    }
  }
  for(const control of ["field","button"]){
    assert.deepEqual(read({...box,control,clip}),{...box,control,clip});
    assert.throws(()=>read({...box,control},1),/Invalid room map/);
  }
  assert.throws(()=>read({...box,control:"input onclick"}),/Invalid room map/);
});

test("only current field and submit boxes can carry a bounded numeric source form group",()=>{
  const box={kind:"box",tag:"div",x:5,y:20,w:90,h:30,bg:"#eeeeee"};
  const read=(n,version=2)=>checkedScene({...page,height:1500,version,nodes:[n]},tileIds).nodes[0];
  for(const control of ["field","button"]){
    const old={...box,control};
    assert.deepEqual(read(old),old);
    for(const formGroup of [1,fullPageLimits.maxNodes])assert.deepEqual(read({...old,formGroup}),{...old,formGroup});
    for(const formGroup of [0,-2,1.2,"3",null,{},[],Infinity,fullPageLimits.maxNodes+1]){
      assert.throws(()=>read({...old,formGroup}),/Invalid room map/);
    }
    assert.throws(()=>read({...old,formGroup:1},1),/Invalid room map/);
  }
  assert.throws(()=>read({...box,formGroup:1}),/Invalid room map/);
  assert.throws(()=>read({...box,control:"audio",formGroup:1}),/Invalid room map/);
  assert.throws(()=>read({...headline,y:30,formGroup:1}),/Invalid room map/);
});

test("full-page relay fragments are bounded logical ranges over original measured graphemes",()=>{
  const node={...headline,text:"A 文",glyphs:[1,0,10,2,10,14,3,14,24],w:24,relay:true,tileGlyphs:[1,3]};
  const read=(n,version=2)=>checkedScene({...page,height:1000,version,nodes:[{...n,y:2}]},tileIds).nodes[0];
  const result=read(node);
  assert.deepEqual(result.tileGlyphs,[1,3]);
  assert.notEqual(result.tileGlyphs,node.tileGlyphs);
  assert.ok(Object.isFrozen(result.tileGlyphs));
  for(const badSpan of [undefined,null,{},[],[2],[0,1,2],[-1,1],[1,1],[2,1],[2,4],[0,.5],[0,"2"],[1,2]]){
    assert.throws(()=>read({...node,tileGlyphs:badSpan}),/Invalid room map/);
  }
  for(const patch of [{relay:false},{relay:"true"},{relay:undefined},{tileId:undefined},{tileId:"step-1"},{glyphs:undefined}]){
    assert.throws(()=>read({...node,...patch}),/Invalid room map/);
  }
  assert.throws(()=>read(node,1),/Invalid room map/);
  const box={kind:"box",tag:"table",x:0,y:2,w:98,h:80,bg:"#eeeeee",relay:true,tileId:node.tileId};
  assert.deepEqual(read(box),box);
  assert.throws(()=>read({...box,tileGlyphs:[0,1]}),/Invalid room map/);
});

// Real libwebp lossless rasters encoded from solid RGB canvases.
const banner=Buffer.from("UklGRnwAAABXRUJQVlA4THAAAAAv/8f/AAdQqkq0pf8BgUCyv/oARfQ/4z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///N8B","base64");
const card=Buffer.from("UklGRkQAAABXRUJQVlA4TDgAAAAv/8O/AAdQqkq0pf8BgUCyP/kGRfQ/4z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//83w==","base64");
const oldPhoto=Buffer.from("UklGRjAAAABXRUJQVlA4TCQAAAAvf8J3AAdQqkq0pf8BAUnS//9hRP8z/vOf//znP//5z3/+fwA=","base64");
const pixel=Buffer.from("UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAdQqkq0pf+BiOh/AAA=","base64");
const imageURL=(bytes,type="webp")=>"data:image/"+type+";base64,"+bytes.toString("base64");
function checkPhotos(images,version=2){
  return checkedScene({...page,version,height:580,images,nodes:[{kind:"box",tag:"div",x:0,y:0,w:32,h:32}]},tileIds).images;
}
function metadataPhoto(original,padding,id=0){
  const chunk=Buffer.alloc(8+padding+(padding%2),id);
  chunk.write("JUNK");chunk.writeUInt32LE(padding,4);
  const result=Buffer.concat([original,chunk]);
  result.writeUInt32LE(result.length-8,4);
  return imageURL(result);
}
test("large room photos use real frame dimensions while legacy rooms retain their original limits",()=>{
  const jpeg=readFileSync(new URL("../editions/lunar-arcade/earthrise.jpg",import.meta.url));
  const widePNG="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAyAAAAABCAYAAAAmaMpmAAAAIklEQVR4nO3BMQEAAAQAMCrIIoAU+kfRwrUtq3cCAADgwQHV+ADejnbPoQAAAABJRU5ErkJggg==";
  const v2=[imageURL(banner),imageURL(jpeg,"jpeg"),widePNG];
  assert.deepEqual(checkPhotos(v2),v2);
  for(const photo of v2)assert.throws(()=>checkPhotos([photo],1),/Invalid room map/);
  assert.deepEqual(checkPhotos([imageURL(oldPhoto)],1),[imageURL(oldPhoto)]);
  assert.throws(()=>checkPhotos([metadataPhoto(pixel,47000)],1),/Invalid room map/);
  for(const [w,h] of [[2049,1],[2048,1025]]){
    const bytes=Buffer.from(banner);
    bytes.writeUInt32LE(w-1+((h-1)<<14),21);
    assert.throws(()=>checkPhotos([imageURL(bytes)]),/Invalid room map/);
  }
  const ext=Buffer.alloc(18);ext.write("VP8X");ext.writeUInt32LE(10,4);
  ext.writeUIntLE(2047,12,3);ext.writeUIntLE(1023,15,3);
  const extended=Buffer.concat([banner.subarray(0,12),ext,banner.subarray(12)]);
  extended.writeUInt32LE(extended.length-8,4);
  assert.deepEqual(checkPhotos([imageURL(extended)]),[imageURL(extended)]);
  const mismatch=Buffer.from(extended);mismatch.writeUIntLE(99,24,3);
  const animation=Buffer.from(extended);animation[20]|=2;
  const empty=Buffer.from(extended.subarray(0,30));empty.writeUInt32LE(22,4);
  for(const data of [mismatch,animation,empty,banner.subarray(0,-1)])
    assert.throws(()=>checkPhotos([imageURL(data)]),/Invalid room map/);
  // A SOF header with no scan or a JPEG without its terminal marker cannot be
  // treated as canvas output, even when the announced size would fit.
  for(const data of [Buffer.from("ffd8ffc00011080010002003011100021100031100ffd9","hex"),jpeg.subarray(0,-2)])
    assert.throws(()=>checkPhotos([imageURL(data,"jpeg")]),/Invalid room map/);
});

test("shared bitmap storage has independent pixel and data URL budgets across all room photos",()=>{
  // 9 × (2048 × 1024) + 1024 × 768 = the previous 64 × 640 × 480 decoded total.
  const pixelLimit=Array.from({length:9},(_,i)=>metadataPhoto(banner,2,i));
  pixelLimit.push(imageURL(card));
  assert.deepEqual(checkPhotos(pixelLimit),pixelLimit);
  assert.throws(()=>checkPhotos([...pixelLimit,imageURL(pixel)]),/Invalid room map/);

  const byteLimit=384*1024,maximumBinary=Math.floor((byteLimit-imageURL(Buffer.alloc(0)).length)/4)*3;
  const evenLimit=maximumBinary-maximumBinary%2;
  const padding=evenLimit-pixel.length-8;
  const images=Array.from({length:10},(_,i)=>metadataPhoto(pixel,padding,i));
  assert.ok(images[0].length<=byteLimit&&images[0].length>=byteLimit-4);
  assert.deepEqual(checkPhotos(images),images);
  assert.throws(()=>checkPhotos([metadataPhoto(pixel,padding+8)]),/Invalid room map/);
  assert.throws(()=>checkPhotos([...images,imageURL(pixel)]),/Invalid room map/);
});
