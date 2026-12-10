// The managed Sites preview passes the listening address and port to scripts.dev.
// Serve the same compiled ESM Worker that the production deployment uses.
import http from "node:http";
import { Readable } from "node:stream";
import {devPublicFetch} from "./dev-public-fetch.mjs";
import {DevHTMLRewriter} from "./dev-html-rewriter.mjs";
import {createPreviewFrameDB} from "./dev-frame-db.mjs";
import "../build.mjs";
const { default: worker } = await import("../dist/server/index.js");
const devFrameDB=createPreviewFrameDB();

function option(key, fallback) {
  const index = process.argv.indexOf(key);
  return index >= 2 ? process.argv[index + 1] : fallback;
}
const host = option("--host", process.env.HOST ?? "127.0.0.1");
const port = Number(option("--port", process.env.PORT ?? 5173));
http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://" + req.headers.host);
    const init = { method: req.method, headers: req.headers };
    if (req.method !== "GET" && req.method !== "HEAD") {
      init.body = Readable.toWeb(req);
      init.duplex = "half";
    }
    const response = await worker.fetch(new Request(url, init), {
      devPublicFetch, devHTMLRewriter: DevHTMLRewriter, devFrameDB,
    });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(res);
    else res.end();
  } catch {
    res.writeHead(500);
    res.end();
  }
}).listen(port, host);
