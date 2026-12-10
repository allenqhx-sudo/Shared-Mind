import test from "node:test";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright-core";
import {build} from "esbuild";
import {chrome} from "../test/page-reader-browser.mjs";

test("a ray trench stays empty when scrolling switches from a bitmap mask to a native clip", {
  skip: chrome ? false : "Set PLAYFIELD_TEST_CHROME to run the pixel comparison",
}, async t => {
  const bundle = await build({
    stdin: {
      contents: `import {createElement} from "react";
        import {createRoot} from "react-dom/client";
        import {flushSync} from "react-dom";
        import {PaperCut,pageWindow} from "./page-world.tsx";
        const root = createRoot(document.getElementById("root"));
        window.paint = (scrollY, holes) => {
          const cameraBand = 256 * Math.floor(scrollY / 256);
          const {top,bottom} = pageWindow({version:2,height:2000},cameraBand,512);
          const el = document.getElementById("root");
          el.style.top = (top-scrollY)+"px";
          el.style.height = (bottom-top)+"px";
          flushSync(() => root.render(createElement(PaperCut, {height:bottom-top,top,holes},
            createElement("div", {style:{position:"absolute",inset:0,background:"white"}}))));
        };`,
      resolveDir: fileURLToPath(new URL(".",import.meta.url)),
    },
    bundle:true, format:"iife", jsx:"automatic", write:false, outdir:"in-memory",
  });
  const browser = await chromium.launch({executablePath:chrome});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1100,height:512},deviceScaleFactor:1});
  await page.setContent('<body style="margin:0;background:black"><main id="root" style="position:absolute;left:0;width:1100px"></main></body>');
  await page.addStyleTag({content:bundle.outputFiles.find(f=>f.path.endsWith(".css")).text});
  await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith(".js")).text});

  // The overlapping craters on the left alternate between the two native
  // clips. Scrolling one pixel drops the first, changing which clip the last
  // uses. With the crater on the right this switches the same visible ray
  // between a bitmap and a native clip without changing any game state.
  const holes = [
    ...[160,300,440,580].map(y=>({x:120,y,r:85})), {x:950,y:600,r:85},
    {kind:"line",x:75,x2:1100,y:600,r:10},
    {kind:"fan",x:260,y:700,r:35,a0:-.5,a1:.5},
    {kind:"fan",x:345,y:700,r:35,a0:.5,a1:-.5},
  ];
  const frames=[];
  for (const scrollY of [511,512,511]) {
    await page.evaluate(({scrollY,holes}) => window.paint(scrollY,holes),{scrollY,holes});
    // Wait for the bitmap to be encoded and painted, including on the revisit.
    await page.waitForFunction(bitmap => {
      const mask = getComputedStyle(document.querySelector(".paper-cut-layer")).maskImage;
      return bitmap ? mask.startsWith("url(") : mask === "none";
    },scrollY===511);
    const png = await page.screenshot();
    const colors = await page.evaluate(async ({data,scrollY}) => {
      const image = new Image();
      image.src = "data:image/png;base64,"+data;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width=image.width; canvas.height=image.height;
      const ctx=canvas.getContext("2d");
      ctx.drawImage(image,0,0);
      return [[550,600],[278,700],[363,700],[550,660]].map(([x,y])=>
        ctx.getImageData(x,y-scrollY,1,1).data[0]);
    },{data:png.toString("base64"),scrollY});
    frames.push(colors);
  }
  assert.deepEqual(frames,Array.from({length:3},()=>[0,0,0,255]),
    "ray, both sword directions and intact paper before, during and after scrolling");
});
