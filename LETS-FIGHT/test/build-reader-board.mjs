// Builds the reader test board as one Cloudflare Worker file.
// Usage: node test/build-reader-board.mjs out.js
import {build} from "esbuild";
import {createHash,randomBytes} from "node:crypto";
import {writeFileSync} from "node:fs";

const here = p => new URL(p, import.meta.url).pathname;
const firebaseStub = {name: "no-firebase", setup(b) {
  b.onResolve({filter: /^firebase\//}, a => ({path: a.path, namespace: "stub"}));
  b.onLoad({filter: /.*/, namespace: "stub"}, () => ({contents: "const f=()=>{throw Error('Firebase is not part of the test board')};" +
    ["getAuth","GoogleAuthProvider","signInWithPopup","signInWithEmailAndPassword","createUserWithEmailAndPassword","signOut","onAuthStateChanged",
     "getDatabase","ref","get","set","remove","onValue","onDisconnect","runTransaction","serverTimestamp","query","orderByKey","endAt","limitToLast",
     "initializeApp","getApp","getApps","connectDatabaseEmulator","connectAuthEmulator","update","child","push","off","limitToFirst","orderByChild","equalTo","startAt"]
      .map(n => `export const ${n}=f;`).join("")}));
}};
// React comes from a CDN so the Worker file stays small enough to deploy by hand.
const reactFromCdn = {name: "react-cdn", setup(b) {
  const urls = {"react": "https://esm.sh/react@19.2.6", "react-dom/client": "https://esm.sh/react-dom@19.2.6/client?deps=react@19.2.6",
    "react/jsx-runtime": "https://esm.sh/react@19.2.6/jsx-runtime"};
  b.onResolve({filter: /^react(?:-dom\/client|\/jsx-runtime)?$/}, a => ({path: urls[a.path], external: true}));
}};
const [ui, agent] = await Promise.all([
  build({entryPoints: [here("./reader-board.tsx")], bundle: true, minify: true, write: false, format: "esm", jsx: "automatic",
    outdir: "/tmp/board-out", entryNames: "board", define: {"process.env.NODE_ENV": '"production"'}, plugins: [firebaseStub, reactFromCdn]}),
  build({entryPoints: [here("../src/daw-agent.mjs")], bundle: true, minify: true, write: false, format: "iife", target: "es2022"}),
]);
const js = ui.outputFiles.find(f => f.path.endsWith(".js")).text, css = ui.outputFiles.find(f => f.path.endsWith(".css"))?.text || "";
const agentCode = agent.outputFiles[0].text;
const v = createHash("sha256").update(js + css).digest("hex").slice(0, 12);
const html = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Playfield 网页读取测试台</title><link rel="stylesheet" href="/board.css?v=${v}"></head><body><div id="root"></div><script type="module" src="/board.js?v=${v}"></script></body></html>`;
const agentPath = "/playfield-agent-" + createHash("sha256").update(agentCode).digest("hex").slice(0, 24) + ".js";
const assets = {"/index.html": ["text/html; charset=utf-8", html], "/board.js": ["text/javascript; charset=utf-8", js],
  "/board.css": ["text/css; charset=utf-8", css], [agentPath]: ["text/javascript; charset=utf-8", agentCode]};
const worker = await build({entryPoints: [here("./reader-board-worker.mjs")], bundle: true, minify: true, write: false, format: "esm",
  platform: "browser", target: "es2022", plugins: [{name: "assets", setup(b) {
    b.onResolve({filter: /^reader-board-assets$/}, () => ({path: "assets", namespace: "assets"}));
    b.onLoad({filter: /.*/, namespace: "assets"}, () => ({contents: `export const ASSETS=${JSON.stringify(assets)};export const AGENT_PATH=${JSON.stringify(agentPath)};export const BUILD_KEY=${JSON.stringify(randomBytes(32).toString("hex"))};`}));
  }}]});
writeFileSync(process.argv[2] || "/tmp/reader-board.worker.js", worker.outputFiles[0].text);
console.log("worker", worker.outputFiles[0].text.length, "bytes; ui", js.length, "agent", agentCode.length);
