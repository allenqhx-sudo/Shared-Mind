import { build } from "esbuild";
import { createHash, randomBytes } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";

const outdir = path.resolve("dist");
// The page reader's agent runs inside proxied websites (opaque origins).
const agent=await build({
  entryPoints:["src/daw-agent.mjs"],bundle:true,minify:true,write:false,
  format:"iife",platform:"browser",target:"es2022",
});
const agentCode=agent.outputFiles[0].text;
const agentFile="playfield-agent-"+createHash("sha256").update(agentCode).digest("hex").slice(0,24)+".js";
const client = await build({
  entryPoints: ["src/main.tsx"], bundle: true, minify: true, format: "esm",
  outdir, write: false, entryNames: "game", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' }, external: ["/fonts/*"],
});
const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".jpg": "image/jpeg", ".txt": "text/plain", ".gz": "application/gzip", ".woff2": "font/woff2" };
const assets = {};
function include(filename, body) {
  const type = types[path.extname(filename)];
  if (!type) throw Error("Unrecognized embedded asset: " + filename);
  const hash = createHash("sha256").update(body).digest("hex").slice(0, 24);
  const etag = '"' + hash + '"';
  assets["/" + filename] = Buffer.isBuffer(body)
    ? { mime: type, etag, encoding: "base64", body: body.toString("base64") }
    : { mime: type + "; charset=utf-8", etag, body };
}
for (const output of client.outputFiles) include(path.relative(outdir, output.path).split(path.sep).join("/"), output.text);
include(agentFile,agentCode);
// A reload fetches the stylesheet and module belonging to this exact release.
const template = await readFile("index.html", "utf8");
const html = template.replace(/\.\/game\.(?:css|js)(?=")/g, url => {
  const asset = assets[url.slice(1)];
  return url + "?v=" + asset.etag.slice(1, -1);
});
include("index.html", html);
include("THIRD-PARTY-NOTICES.txt", await readFile("THIRD-PARTY-NOTICES.txt", "utf8"));
// Inter, served with the game so the menus look the same everywhere.
for (const name of await readdir("fonts")) include("fonts/" + name, await readFile("fonts/" + name, path.extname(name) === ".woff2" ? undefined : "utf8"));
include("editions/mdn-bears/LICENSE.txt", await readFile("editions/mdn-bears/LICENSE.txt", "utf8"));
const editionDir = "editions/lunar-arcade";
for (const name of await readdir(editionDir)) {
  const filename = editionDir + "/" + name;
  include(filename, await readFile(filename, path.extname(name) === ".jpg" ? undefined : "utf8"));
}

// `node build.mjs --cloudflare <file>`: the same game as one plain Cloudflare
// Worker file (no D1: read passes are signed with a secret made for this build).
const cf = process.argv.indexOf("--cloudflare");
if (cf >= 0) {
  const outfile = path.resolve(process.argv[cf + 1] || "dist-cloudflare/worker.js");
  // --no-secret: for a Worker deployed from a Git repository, which signs read
  // passes with its version ID instead (see deploy/wrangler.jsonc).
  const secret = process.argv.includes("--no-secret") ? null : randomBytes(32).toString("hex");
  await build({
    stdin: { contents: 'import {createWorker} from "./server/worker.mjs"; export default createWorker(' + JSON.stringify(assets) + ',' + JSON.stringify("/"+agentFile) + ',' + (secret ? '{leaseSecret:' + JSON.stringify(secret) + '}' : '{}') + ');', resolveDir: process.cwd() },
    bundle: true, minify: true, format: "esm", platform: "browser", target: "es2022", outfile,
  });
  console.log("Cloudflare worker:", outfile);
  process.exit(0);
}

// A Sites ESM Worker serves its own assets from one module. Remove the old
// generated static build so stale assets cannot enter the Worker artifact.
await rm(outdir, { recursive: true, force: true });
await mkdir(path.join(outdir, ".openai"), { recursive: true });
await build({
  stdin: { contents: 'import {createWorker} from "./server/worker.mjs"; export default createWorker(' + JSON.stringify(assets) + ',' + JSON.stringify("/"+agentFile) + ');', resolveDir: process.cwd() },
  bundle: true, minify: true, format: "esm", platform: "browser", target: "es2022",
  outfile: path.join(outdir, "server/index.js"),
});
await copyFile(".openai/hosting.json", path.join(outdir, ".openai/hosting.json"));
