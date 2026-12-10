// An offline copy of the internet for the page reader's browser test: the
// game (served by the real Worker), a website with a client-side router, a
// streamed server-rendered page, a broken single-page app, and a CDN.
import {readFileSync,existsSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import path from "node:path";
import {build} from "esbuild";
import {createWorker} from "../server/worker.mjs";
import {DevHTMLRewriter} from "../server/dev-html-rewriter.mjs";
import {createPreviewFrameDB} from "../server/dev-frame-db.mjs";

export const GAME = "https://playfield.example.net";
export const SITE = "https://museum.example.org";
export const CDN = "https://cdn.example.com";

const root = new URL("../", import.meta.url);
const file = name => readFileSync(new URL(name, root));
const jpg = name => file("editions/lunar-arcade/" + name);
const fontPath = "/usr/share/fonts/truetype/google-fonts/ofl/gelasio/Gelasio[wght].ttf";
export const hasFont = existsSync(fontPath);

const spaShell = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Moon Museum</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/static/site.css">
<script src="${CDN}/lib/helper.js"></script>
</head><body><div id="app"><p class="loading">Loading…</p></div>
<script type="module" src="/static/app.js"></script></body></html>`;

const appJs = `
const app = document.getElementById("app");
// A client-side router: only the real path renders the gallery.
if (location.pathname !== "/gallery/moon") { app.innerHTML = "<h1>Not found: " + location.pathname + "</h1>"; }
else {
  localStorage.setItem("seen", "1");
  document.cookie = "visit=1; path=/";
  const data = await (await fetch("/api/exhibits.json")).json();
  app.innerHTML = \`
  <header class="hero"><h1>\${data.title}</h1><p class="lede">\${data.lede}</p></header>
  <main>
    <section class="cards">\${data.items.map(i => \`
      <article class="card"><img src="\${i.img}" alt="\${i.alt}" width="240" height="160">
      <h2>\${i.name}</h2><p>\${i.text}</p><button class="go">Visit</button></article>\`).join("")}
    </section>
    <aside class="note"><span class="badge">New</span> Open every evening until the last train leaves.</aside>
    <div class="banner"></div>
    <p class="cdn">\${window.helperText || "no helper"}</p>
    <input class="search" placeholder="Search the archive">
  </main>\`;
  const late = document.createElement("img");
  late.src = "/img/late.jpg"; late.alt = "Split rock"; late.className = "late";
  setTimeout(() => app.append(late), 300);
}`;

const siteCss = `
${hasFont ? '@font-face{font-family:"Museum Serif";src:url(/fonts/museum.ttf) format("truetype");font-weight:100 900;font-style:normal}' : ""}
*{box-sizing:border-box} body{margin:0;font:17px/1.45 "Museum Serif",Georgia,serif;background:#f6f1e7;color:#1d1b16}
.hero{padding:40px 60px;background:linear-gradient(90deg,#1b2a4a,#3d5a8a);color:#fff}
.hero h1{margin:0;font-size:52px;letter-spacing:-.02em}
.lede{margin:8px 0 0;font-size:20px;opacity:.9}
main{padding:30px 60px}
.cards{display:flex;gap:24px}
.card{width:280px;padding:16px;background:#fff;border:2px solid #c9b99a;border-radius:12px;box-shadow:0 6px 0 #d8ccb3}
.card img{display:block;width:240px;height:160px;object-fit:cover;border-radius:8px}
.card h2{font-size:24px;margin:12px 0 4px}
.go{padding:8px 16px;background:#e2fc70;border:2px solid #211c33;border-radius:6px;font-weight:700}
.note{margin-top:28px;padding:14px 18px;border-left:6px solid #ff917e;background:rgba(255,145,126,.18)}
.badge{display:inline-block;padding:2px 8px;background:#211c33;color:#fff;border-radius:99px;font:700 12px/1.6 monospace}
.badge::before{content:"★ "}
.banner{margin-top:24px;height:120px;background:url(/img/banner.jpg) center/cover no-repeat;border-radius:10px}
.search{margin-top:18px;width:320px;padding:10px;border:1px solid #888;font-size:16px}
.late{display:block;margin-top:20px;width:300px;height:180px;object-fit:cover}
`;

// React streaming SSR: the real content arrives hidden in a later segment.
const streamPage = `<!doctype html><html><head><title>Stream</title><style>body{font:18px sans-serif;margin:30px}</style></head><body>
<h1>Streaming gallery</h1><!--$?--><template id="B:0"></template><p>Loading exhibits…</p><!--/$-->
<div hidden id="S:0"><h2>Rocks from the Moon</h2><p>Apollo 15 brought back the Genesis Rock.</p></div>
<script>throw new Error("hydration scripts are blocked")</script></body></html>`;

// A single-page app whose scripts wipe the server-rendered content.
const thinPage = `<!doctype html><html><head><title>Archive</title><style>body{font:16px Georgia;margin:24px}</style></head><body>
<div id="root">${Array.from({length: 40}, (_, i) => `<p>Archive entry ${i + 1}: lunar sample catalogue with detailed notes.</p>`).join("")}</div>
<script>document.getElementById("root").innerHTML="<p>…</p>";</script></body></html>`;

// A long page: content far below the old 2600 px limit.
const longPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Long</title><style>
body{margin:0;font:18px/1.5 sans-serif} section{height:1900px;padding:20px;border-bottom:4px solid #345}
</style></head><body><h1>Long page</h1>
<section>First floor</section><section>Second floor</section><section>Third floor</section><section>Fourth floor</section>
<p id="bottom">Bottom shelf</p><section>Basement</section><section>Under the basement</section><section>Very deep</section>
</body></html>`;

// What a hidden frame that is never painted gets wrong: sections that fade in on
// scroll, a floating label over a placeholder shown only on focus, a video with
// no poster, and a background as tall as a very long document.
const revealPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Reveal</title><style>
body{margin:0;font:16px/1.4 sans-serif}
.wall{position:absolute;left:0;top:0;width:100%;height:90000px;background:#f4f1ea;border:2px solid #333;z-index:-1}
.fade{opacity:0;transform:translateY(40px);padding:20px;background:#dfe;margin:20px}
.menu{position:absolute;top:10px;right:10px;opacity:0;background:#fff;padding:8px}
.field{position:relative;width:300px;margin:20px}
.field label{position:absolute;left:12px;top:12px;color:#555}
.field input{width:100%;height:44px;padding:0 12px;box-sizing:border-box;font:16px sans-serif}
.field input::placeholder{opacity:0}
video{display:block;margin:20px;width:320px;height:192px}
</style></head><body><div class="wall"></div>
<h1>Reveal test</h1>
<section class="fade"><h2>Revealed section</h2><p>Shown once seen.</p></section>
<nav class="menu">Hidden menu entry</nav>
<div class="field"><label for="e">Enter your email</label><input id="e" type="email" placeholder="you@domain.com"></div>
<video src="/clip.webm" muted></video>
</body></html>`;

// Many kinds of paint at once: scripts, RTL and CJK text, emoji, translucent
// and rounded boxes, several gradients, inline SVG, canvas, video posters,
// patterns, overflow, fixed headers, a closed <details>, and a very long page.
const stressPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Stress test — every paint</title>
<link rel="stylesheet" href="/static/stress.css"></head><body>
<header class="fixed">Fixed header <a href="/x">link</a></header>
<main>
<h1 class="shadowed">Every paint, one page</h1>
<p class="spaced">Letter-spaced <u>underlined</u> <s>struck</s> <em>italic</em> <strong>bold</strong> text with an emoji 🚀 and 漢字かなカナ한글.</p>
<p dir="rtl" lang="ar">مرحبا بالعالم، هذه صفحة اختبار للنص من اليمين إلى اليسار.</p>
<div class="grads"><div class="g1"></div><div class="g2"></div><div class="g3"></div><div class="g4"></div><div class="g5"></div></div>
<div class="boxes"><div class="b1">translucent</div><div class="b2">dashed</div><div class="b3">inset shadow</div><div class="b4">rotated</div></div>
<svg class="icon" viewBox="0 0 24 24" width="48" height="48"><circle cx="12" cy="12" r="10" fill="#e33"/><path d="M7 12h10" stroke="#fff" stroke-width="3"/></svg>
<canvas id="cv" width="120" height="60"></canvas>
<video poster="/img/earthrise.jpg" width="200" height="120" src="/video.mp4"></video>
<iframe src="https://elsewhere.example.org/" width="200" height="80"></iframe>
<picture><source srcset="/img/split.jpg 1x" type="image/jpeg"><img src="/img/none.jpg" alt="Picture element" class="pic"></picture>
<img data-src="/img/bootprint.jpg" src="/blank.gif" class="lazy" alt="Lazy loaded" loading="lazy">
<div class="pattern"></div>
<div class="scroller"><p>${"Overflowing scroll content. ".repeat(40)}</p></div>
<details><summary>Closed details</summary><p>Hidden details text should not appear.</p></details>
<div class="cv-hidden">content-visibility hidden text</div>
<ul class="list"><li>First bullet</li><li>Second bullet</li></ul>
<table class="t"><tr><th>Head</th><th>Other</th></tr><tr><td>Cell one</td><td>Cell two</td></tr></table>
<p class="long">${"A long paragraph that wraps over many lines to test text runs. ".repeat(30)}</p>
${Array.from({length: 120}, (_, i) => `<div class="row"><span class="n">${i}</span> Row ${i} with <b>bold</b> and <i>italic</i> words</div>`).join("")}
</main>
<script>const c=document.getElementById("cv").getContext("2d");c.fillStyle="#3a7";c.fillRect(0,0,120,60);c.fillStyle="#fff";c.fillText("canvas",30,35);</script>
</body></html>`;

const stressCss = `
body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#fff}
.fixed{position:fixed;top:0;left:0;right:0;height:40px;background:rgba(20,20,40,.85);color:#fff;z-index:10;padding:8px 20px}
main{padding:60px 40px}
.shadowed{font-size:44px;text-shadow:2px 2px 0 rgba(200,0,0,.5)}
.spaced{letter-spacing:.12em}
.grads{display:flex;gap:10px}.grads div{width:140px;height:70px;border-radius:8px}
.g1{background:linear-gradient(135deg,#f06,#48f)}
.g2{background:radial-gradient(circle,#ff0,#f80)}
.g3{background:repeating-linear-gradient(45deg,#222 0 10px,#555 10px 20px)}
.g4{background:conic-gradient(red,yellow,green,blue,red)}
.g5{background:linear-gradient(to right,rgba(0,0,0,0),rgba(0,0,0,.6)),url(/img/earthrise.jpg) center/cover}
.boxes{display:flex;gap:16px;margin-top:20px}.boxes div{width:150px;height:70px;padding:8px}
.b1{background:rgba(0,120,255,.3);border:3px solid rgba(0,0,0,.4)}
.b2{border:4px dashed #c33;border-radius:50%}
.b3{box-shadow:inset 0 0 12px #000,0 4px 10px rgba(0,0,0,.4);background:#eef}
.b4{transform:rotate(12deg);background:#fd0}
.icon{display:block;margin:10px 0}
.pic{width:220px;height:140px;object-fit:cover;object-position:20% 80%;border-radius:20px 4px 20px 4px}
.lazy{width:180px;height:120px;object-fit:contain;background:#000}
.pattern{width:300px;height:60px;background:url(/img/bootprint.jpg) 0 0/30px 30px repeat}
.scroller{width:300px;height:80px;overflow:auto;border:1px solid #999}
.cv-hidden{content-visibility:hidden}
.t{border-collapse:collapse}.t td,.t th{border:1px solid #888;padding:4px 10px}
.row{padding:4px 0;border-bottom:1px solid #eee}.n{display:inline-block;width:40px;color:#888}
`;

export function siteResponse(url, init = {}) {
  const u = new URL(url);
  const html = body => new Response(body, {headers: {"content-type": "text/html; charset=utf-8", "set-cookie": "tracker=1", "x-frame-options": "DENY",
    "content-security-policy": "default-src 'self'"}});
  if (u.origin === CDN) {
    if (u.pathname === "/lib/helper.js") return new Response('window.helperText="Loaded from the CDN";', {headers: {"content-type": "text/javascript"}});
    return new Response("missing", {status: 404});
  }
  if (u.origin !== SITE) return new Response("unknown host", {status: 502});
  switch (u.pathname) {
    case "/gallery/moon": return html(spaShell);
    case "/old-gallery": return new Response(null, {status: 301, headers: {location: "/gallery/moon"}});
    case "/stream": return html(streamPage);
    case "/stress": return html(stressPage);
    case "/reveal": return html(revealPage);
    case "/long": return html(longPage);
    case "/clip.webm": return new Response(file("test/fixtures/clip.webm"), {headers: {"content-type": "video/webm"}});
    case "/static/stress.css": return new Response(stressCss, {headers: {"content-type": "text/css"}});
    case "/thin": return html(thinPage);
    case "/static/app.js": return new Response(appJs, {headers: {"content-type": "text/javascript"}});
    case "/static/site.css": return new Response(siteCss, {headers: {"content-type": "text/css"}});
    case "/api/exhibits.json": return Response.json({title: "Moonrise Gallery", lede: "Photographs and stones from six landings.", items: [
      {name: "Earthrise", img: "/img/earthrise.jpg", alt: "Earth over the lunar horizon", text: "Apollo 8, December 1968."},
      {name: "Bootprint", img: "/img/bootprint.jpg", alt: "A bootprint in lunar dust", text: "Apollo 11, July 1969."},
      {name: "Split Rock", img: "/img/split.jpg", alt: "", text: "Apollo 17, December 1972."}]});
    case "/img/earthrise.jpg": return new Response(jpg("earthrise.jpg"), {headers: {"content-type": "image/jpeg"}});
    case "/img/bootprint.jpg": case "/img/banner.jpg": return new Response(jpg("bootprint.jpg"), {headers: {"content-type": "image/jpeg"}});
    case "/img/split.jpg": case "/img/late.jpg": return new Response(jpg("split-rock.jpg"), {headers: {"content-type": "image/jpeg"}});
    case "/fonts/museum.ttf": return hasFont ? new Response(readFileSync(fontPath), {headers: {"content-type": "font/ttf"}}) : new Response("", {status: 404});
    case "/video.mp4": return new Response(new Uint8Array(1000), {headers: {"content-type": "video/mp4"}});
    default: return new Response("Not found", {status: 404, headers: {"content-type": "text/plain"}});
  }
}

export async function gameWorker() {
  const [harness, agent] = await Promise.all([
    build({entryPoints: [new URL("./page-reader-harness.tsx", import.meta.url).pathname], bundle: true, write: false, format: "esm",
      jsx: "automatic", outdir: "/tmp/harness-out", define: {"process.env.NODE_ENV": '"production"'}}),
    build({entryPoints: [new URL("../src/daw-agent.mjs", import.meta.url).pathname], bundle: true, write: false, format: "iife"}),
  ]);
  const assets = {};
  const add = (name, body, mime) => {
    const etag = '"' + createHash("sha256").update(body).digest("hex").slice(0, 24) + '"';
    assets[name] = Buffer.isBuffer(body) ? {mime, etag, encoding: "base64", body: body.toString("base64")} : {mime, etag, body};
  };
  for (const out of harness.outputFiles) add("/" + path.basename(out.path), out.text, out.path.endsWith(".css") ? "text/css" : "text/javascript");
  add("/index.html", '<!doctype html><meta charset="utf-8"><title>Reader test</title><link rel="stylesheet" href="/page-reader-harness.css"><body style="margin:0"><script type="module" src="/page-reader-harness.js"></script>', "text/html; charset=utf-8");
  const agentPath = "/playfield-agent-test.js";
  add(agentPath, agent.outputFiles[0].text, "text/javascript");
  for (const name of readdirSync(new URL("editions/lunar-arcade/", root))) {
    add("/editions/lunar-arcade/" + name, name.endsWith(".jpg") ? jpg(name) : jpg(name).toString("utf8"),
      name.endsWith(".jpg") ? "image/jpeg" : name.endsWith(".css") ? "text/css" : "text/html; charset=utf-8");
  }
  const upstream = [];
  const env = {
    DB: createPreviewFrameDB(), devHTMLRewriter: DevHTMLRewriter, devVerify: async () => "tester",
    devPublicFetch: async (url, init) => { upstream.push({url, method: init?.method || "GET", headers: Object.fromEntries(new Headers(init?.headers))}); return siteResponse(url, init); },
  };
  const worker = createWorker(assets, agentPath);
  return {fetch: request => worker.fetch(request, env, {}), upstream};
}
