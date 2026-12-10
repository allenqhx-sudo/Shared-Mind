import assert from "node:assert/strict";
import test from "node:test";
import {captureGradient,captureShadows,gradientCSS,shadowsCSS} from "./page-effects.mjs";
import {checkedScene} from "./room-scene.mjs";
import {selectPagePlatforms} from "./page-routes.mjs";
const toHex=v=>({"rgb(0, 0, 0)":"#000000","rgba(0, 0, 0, 0.5)":"#00000080","transparent":"#00000000"})[v]??v;
const page={version:2,width:1100,height:580,scale:1,offsetX:0,offsetY:0,background:"#ffffff",images:[]};
const box={kind:"box",tag:"div",x:40,y:150,w:200,h:65,bg:"#dedede",ink:"#10101022",border:[[1,"#888888","#00000070"],null,null,null]};
const validate=node=>checkedScene({...page,nodes:[node]},new Set()).nodes[0];

test("single gradients and multiple box shadows preserve ordered stops, lengths and source alpha",()=>{
  const gradient=captureGradient("linear-gradient(to right, rgba(0, 0, 0, 0.5) 0% 10%, #ffffff, transparent)",toHex);
  const shadows=captureShadows("rgba(0, 0, 0, 0.5) 0px 0px 6px 0px, inset rgb(0, 0, 0) 2px 3px 4px -1px",toHex);
  assert.deepEqual(gradient,{angle:90,stops:[[0,"#00000080"],[10,"#00000080"],[55,"#ffffff"],[100,"#00000000"]]});
  assert.deepEqual(shadows,[[0,0,6,0,"#00000080",false],[2,3,4,-1,"#000000",true]]);
  const valid=validate({...box,gradient,shadows});
  assert.equal(valid.ink,box.ink);
  assert.deepEqual(valid.border,box.border);
  assert.ok(Object.isFrozen(valid.gradient.stops[0])&&Object.isFrozen(valid.shadows[1]));
  assert.match(gradientCSS(valid.gradient),/linear-gradient\(90deg, #00000080 0%/);
  assert.equal(shadowsCSS(valid.shadows),"0px 0px 6px 0px #00000080, inset 2px 3px 4px -1px #000000");
});

test("malformed effects cannot supply CSS text or unbounded layers through room metadata",()=>{
  const bad="url(https://public.example/test)";
  for(const patch of [{ink:bad},{border:[[1,"#ffffee",bad],null,null,null]},
    {gradient:{angle:90,stops:[[0,"#eeeeee"],[100,bad]]}},
    {gradient:{angle:90,stops:[[0,"#eeeeee"],[100,"#ff0000"]],url:bad}},
    {shadows:[[0,0,90000,0,"#000000",false]]},{shadows:[[0,0,1,0,bad,false]]}]){
    assert.throws(()=>validate({...box,...patch}),/Invalid room map/);
  }
  assert.equal(captureGradient("url(https://public.example/test)",toHex),undefined);
  assert.equal(captureGradient("linear-gradient(#000000 30px, #ffffff)",toHex),undefined);
  assert.equal(shadowsCSS([[0,0,0,0,bad,false]]),undefined);
});

test("a photo still supports feet beneath a translucent overlay; an opaque panel covers it",()=>{
  const tile={id:"web-1",x:100,y:100,w:180,h:20,art:"web"};
  const image={kind:"image",tag:"img",x:100,y:100,w:180,h:80,tileId:tile.id};
  const overlay={kind:"box",tag:"div",bg:"#aaaaaa",x:15,y:80,w:800,h:130};
  const select=n=>selectPagePlatforms([tile],{...page,nodes:[image,n]},{maxTiles:1024}).tiles;
  assert.ok(select({...overlay,ink:"#00000055"}).some(t=>t.id===tile.id));
  assert.ok(!select(overlay).some(t=>t.id===tile.id));
});
