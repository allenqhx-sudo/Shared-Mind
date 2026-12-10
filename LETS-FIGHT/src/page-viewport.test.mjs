import test from "node:test";
import assert from "node:assert/strict";
import {normalizePageLayout,pageViewport} from "./page-viewport.mjs";
import {layoutDocumentPlatforms} from "./import-map-layout.mjs";

test("a desktop room uses the host's measured CSS viewport and bounds unusual window sizes",()=>{
  assert.deepEqual(pageViewport(1440,900),{width:1440,height:900});
  assert.deepEqual(pageViewport(),{width:1100,height:580});
  assert.deepEqual(pageViewport(320,650),{width:1100,height:650});
  assert.deepEqual(pageViewport(8000,4000),{width:1920,height:1440});
});

test("paint, ledges and individual glyphs keep the same desktop geometry in the shared world",()=>{
  const rect={x:130,y:260,w:650,h:65};
  const feature={id:"heading",kind:"heading",...rect,title:"Hi"};
  const page={pageWidth:1430,pageHeight:1950,features:[feature],capture(tiles,images){
    return {version:2,width:1430,height:1950,scale:1,offsetX:0,offsetY:0,contentWidth:1430,background:"#ffffff",
      images,nodes:[{...rect,kind:"text",text:"Hi",size:26,baseline:39,glyphs:[1,0,26,2,26,39],
        tileId:tiles.get("heading"),clip:[0,13,0,0],shadow:[13,26,39,"#111111"]}]};
  }};
  const layout=normalizePageLayout(page);
  const {featureTiles,tiles}=layoutDocumentPlatforms(layout.features,layout,{maxTiles:50});
  const scene=layout.capture(featureTiles,[]);
  assert.deepEqual([scene.width,scene.height,scene.contentWidth],[1100,1500,1100]);
  assert.deepEqual([tiles[0].x,tiles[0].y,tiles[0].w],[100,200,500]);
  const [text]=scene.nodes;
  assert.deepEqual([text.x,text.y,text.w,text.h,text.size],[100,200,500,50,20]);
  assert.equal(text.tileId,tiles[0].id);
  assert.equal(text.baseline,30);
  assert.deepEqual(text.glyphs,[1,0,20,2,20,30]);
  assert.deepEqual(text.clip,[0,10,0,0]);
  assert.deepEqual(text.shadow,[10,20,30,"#111111"]);
  const oldWidth={...page,pageWidth:1100};
  assert.equal(normalizePageLayout(oldWidth),oldWidth);
});
