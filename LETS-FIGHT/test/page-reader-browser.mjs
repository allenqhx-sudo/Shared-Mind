// Drives the page reader in a real Chrome against the offline fixture.
// Usage: node test/page-reader-browser.mjs [screenshot-dir]
import {existsSync,mkdirSync} from "node:fs";
import {chromium} from "playwright-core";
import {GAME,SITE,CDN,gameWorker,siteResponse} from "./page-reader-fixture.mjs";

export const chrome = process.env.PLAYFIELD_TEST_CHROME || ["/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);

async function fulfill(route, response) {
  const headers = {};
  response.headers.forEach((v, k) => { headers[k] = v; });
  const body = response.body ? Buffer.from(await response.arrayBuffer()) : undefined;
  await route.fulfill({status: response.status, headers, body});
}

export async function openReader({shots, stallFrames = false} = {}) {
  const game = await gameWorker();
  const browser = await chromium.launch({executablePath: chrome, args: ["--no-sandbox"]});
  const context = await browser.newContext({viewport: {width: 1280, height: 800}});
  // Like a browser that is not painting the hidden frame: animation frames never come.
  if (stallFrames) await context.addInitScript(() => { if (location.pathname.startsWith("/p/")) window.requestAnimationFrame = () => 0; });
  const log = [];
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    try {
      if (url.origin === GAME) {
        const headers = await request.allHeaders();
        // Interception hides Fetch Metadata. Chrome marks requests from the
        // proxied page's opaque origin as cross-site and sends no Referer.
        if (request.frame()?.url().includes("/p/") && !/^\/(?:p|api)\//.test(url.pathname)) {
          headers["sec-fetch-site"] = "cross-site";
          delete headers.referer;
        }
        const init = {method: request.method(), headers};
        const body = request.postDataBuffer();
        if (body && !["GET", "HEAD"].includes(init.method)) init.body = body;
        log.push(request.method() + " " + url.pathname.replace(/\/p\/[0-9a-f]{64}/, "/p/<lease>") + url.search.replace(/lease=[0-9a-f]{64}/, "lease=<lease>") + " [" + (headers["sec-fetch-dest"] || "") + "]");
        return await fulfill(route, await game.fetch(new Request(url, init)));
      }
      if (url.origin === SITE || url.origin === CDN) return await fulfill(route, siteResponse(url.href));
      return route.abort();
    } catch (error) {
      console.error("route failed", url.href, error);
      return route.abort();
    }
  });
  const page = await context.newPage();
  page.on("console", m => { if (m.type() === "error" || m.type() === "warning") log.push("console " + m.type() + ": " + m.text().slice(0, 200)); });
  page.on("pageerror", e => log.push("pageerror: " + e.message));
  await page.goto(GAME + "/");
  await page.waitForFunction(() => window.readerTest);
  if (shots) mkdirSync(shots, {recursive: true});
  return {browser, context, page, game, log};
}

async function main() {
  const shots = process.argv[2] || "/tmp/reader-shots";
  const {browser, context, page, game, log} = await openReader({shots});
  const summary = map => {
    const n = map.scene.nodes;
    const kinds = {};
    for (const x of n) kinds[x.kind] = (kinds[x.kind] || 0) + 1;
    return {id: map.id, title: map.title, tiles: map.tiles.length, height: map.scene.height, kinds, images: map.scene.images.length,
      fonts: (map.scene.fonts || []).map(f => f.family + " " + f.weight + "-" + (f.weightMax || f.weight)),
      bytes: JSON.stringify(map).length, text: n.filter(x => x.kind === "text").map(x => x.text).join(" | ").slice(0, 600)};
  };
  const cases = [
    ["spa", SITE + "/gallery/moon"],
    ["redirect", SITE + "/old-gallery"],
    ["stream", SITE + "/stream"],
    ["thin", SITE + "/thin"],
    ["stress", SITE + "/stress"],
    ["night", "https://page-playfield.allenqhx.chatgpt.site/editions/night-arcade/index.html"],
    ["edition", "https://page-playfield.allenqhx.chatgpt.site/editions/lunar-arcade/index.html"],
  ];
  for (const [name, url] of cases) {
    const t0 = Date.now();
    try {
      const result = await page.evaluate(u => window.readerTest.url(u), url);
      console.log("\n==", name, Date.now() - t0 + "ms", JSON.stringify({phases: result.phases, partial: result.partial, scriptsRan: result.scriptsRan, fallback: result.fallback}));
      console.log(JSON.stringify(summary(result.map), null, 1));
      const view = await context.newPage();
      await view.goto(GAME + "/");
      await view.waitForFunction(() => window.readerTest);
      await view.evaluate(m => window.readerTest.render(m), result.map);
      await view.waitForTimeout(600);
      await view.setViewportSize({width: 1100, height: Math.min(1400, result.map.scene.height)});
      await view.screenshot({path: `${shots}/${name}-map.png`});
      await view.close();
    } catch (error) {
      console.log("\n==", name, "FAILED", error.message.slice(0, 500));
    }
  }
  // the original pages, for comparison
  const original = await context.newPage();
  await original.setViewportSize({width: 1280, height: 900});
  await original.goto(SITE + "/gallery/moon");
  await original.waitForTimeout(800);
  await original.screenshot({path: `${shots}/spa-original.png`});
  const local = await page.evaluate(() => window.readerTest.file("saved.html",
    '<!doctype html><title>Saved</title><style>body{font:18px Georgia;margin:30px}h1{color:#a33}</style><h1>My saved notes</h1><p>Written offline.</p><input value="secret value"><p style="position:absolute;clip:rect(0 0 0 0)">hidden text</p><img src="https://tracker.example.com/p.gif">'));
  console.log("\n== local", JSON.stringify(summary(local.map), null, 1));
  console.log("\n== requests\n" + log.slice(0, 400).join("\n"));
  console.log("\n== upstream", game.upstream.length, JSON.stringify(game.upstream.slice(0, 3), null, 1));
  await browser.close();
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
