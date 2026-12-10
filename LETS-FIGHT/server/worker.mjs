import { scriptDemoResponse } from "./script-demo.mjs";
import {createPageProxy,isProxyRoute} from "./page-proxy.mjs";
import {signedLeases} from "./signed-leases.mjs";

// leaseSecret: only for a deployment with no D1 binding (a plain Cloudflare
// Worker); read passes are then signed instead of stored.
export function createWorker(assets, agentPath, {leaseSecret} = {}) {
  let proxy, proxyEnv;
  function pageProxy(env) {
    // Hosted Workers use public internet egress. Node development supplies
    // its own address-pinned adapter instead of falling back to Node fetch.
    const hosted = typeof WebSocketPair === "function" && typeof HTMLRewriter === "function";
    if (!proxy || proxyEnv !== env) {
      proxyEnv = env;
      const db = hosted ? env?.DB : env?.DB ?? env?.devFrameDB;
      // A Worker deployed from Git carries no secret in its code: its own
      // deployment's version ID (version_metadata binding) signs the passes.
      const secret = env?.LEASE_SECRET || leaseSecret || env?.CF_VERSION?.id;
      proxy = createPageProxy({
        fetch: hosted ? (...args) => fetch(...args) : env?.devPublicFetch,
        Rewriter: hosted ? globalThis.HTMLRewriter : env?.devHTMLRewriter,
        db,
        ...(!db && secret ? {leases: signedLeases(secret)} : {}),
        agentPath,
        ...(env?.devVerify ? {verify: env.devVerify} : {}),
        allowLocal: !hosted && env?.devAllowLocal === true,
      });
    }
    return proxy;
  }
  return {
    async fetch(request, env, context) {
      const path = new URL(request.url).pathname;
      const demo = scriptDemoResponse(request, path);
      if (demo) return demo;
      if (isProxyRoute(path)) {
        const response = await pageProxy(env).handle(request);
        if (response) return response;
      }
      const key = path === "/" ? "/index.html" : path;
      if (!Object.hasOwn(assets, key)) {
        // A root-relative request from a page being read in the importer's
        // sandboxed frame (it carries no Referer to route it by).
        const routed = await pageProxy(env).recentRequest(request, new URL(request.url));
        return routed ?? new Response("Not found", { status: 404 });
      }
      if (!["GET", "HEAD"].includes(request.method)) {
        return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
      }
      const { body, mime, etag, encoding } = assets[key];
      const headers = {
        "Content-Type": mime,
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
        ETag: etag,
      };
      if (key === "/index.html") {
        headers["Permissions-Policy"] = "local-network-access=(), local-network=(), loopback-network=()";
      }
      if (key === agentPath) {
        // Loaded by proxied pages, which run in an opaque origin.
        headers["Cache-Control"]="public, max-age=31536000, immutable";
        headers["Cross-Origin-Resource-Policy"]="cross-origin";
        headers["Access-Control-Allow-Origin"]="*";
      }
      if (request.headers.get("If-None-Match")?.split(/,\s*/).includes(etag)) {
        return new Response(null, { status: 304, headers });
      }
      if (request.method === "HEAD") return new Response(null, { headers });
      const data = encoding === "base64" ? Uint8Array.from(atob(body), c => c.charCodeAt(0)) : body;
      return new Response(data, { headers });
    },
  };
}
