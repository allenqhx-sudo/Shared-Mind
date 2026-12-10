// Stand-alone Cloudflare Worker for the reader test board: the same page proxy
// as the game, with signed stateless leases instead of D1 and no sign-in.
import {createPageProxy,isProxyRoute} from "../server/page-proxy.mjs";
import {ASSETS,AGENT_PATH,BUILD_KEY} from "reader-board-assets";

const enc = new TextEncoder();
let keyPromise;
const hmacKey = env => keyPromise ??= crypto.subtle.importKey("raw", enc.encode(env?.LEASE_SECRET || BUILD_KEY), {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
async function sign(env, expHex) { return hex(await crypto.subtle.sign("HMAC", await hmacKey(env), enc.encode(expHex))).slice(0, 48); }
const leases = env => ({
  async mint(_uid, now) {
    const expires = now + 4 * 60_000, expHex = expires.toString(16).padStart(16, "0");
    return {lease: expHex + await sign(env, expHex), expires};
  },
  async check(lease, now) {
    const expHex = lease.slice(0, 16);
    return parseInt(expHex, 16) > now && await sign(env, expHex) === lease.slice(16);
  },
});

let proxy;
export default {
  async fetch(request, env) {
    proxy ??= createPageProxy({
      fetch: (...args) => fetch(...args), Rewriter: HTMLRewriter, db: null, agentPath: AGENT_PATH, leases: leases(env),
      verify: async req => "ip:" + (req.headers.get("cf-connecting-ip") || "unknown"),
    });
    const url = new URL(request.url);
    const path = url.pathname;
    if (isProxyRoute(path)) {
      const response = await proxy.handle(request);
      if (response) return response;
    }
    const asset = ASSETS[path === "/" ? "/index.html" : path];
    if (!asset) return (await proxy.recentRequest(request, url)) ?? new Response("Not found", {status: 404});
    const headers = {"content-type": asset[0], "cache-control": "no-cache", "x-content-type-options": "nosniff"};
    if (path === AGENT_PATH) Object.assign(headers, {"cache-control": "public, max-age=31536000, immutable", "cross-origin-resource-policy": "cross-origin", "access-control-allow-origin": "*"});
    return new Response(asset[1], {headers});
  },
};
