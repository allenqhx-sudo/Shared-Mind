// Page proxy for the map importer: the same approach as Sprite Fusion's
// "Destroy Any Website". A website is shown to the game's hidden frame either
//
//   GET /api/page?lease=&url=     static: HTML with <base>, stylesheets routed through
//                                 /api/asset, scripts removed, CSP sandbox without scripts
//   GET /api/asset?lease=&url=    stylesheets (url()/@import rewritten), fonts and images
//   /p/<lease>/<proto>/<host><path>
//                                 live: a reverse proxy. A document loaded in the game's
//                                 frame gets the extractor agent injected and runs its own
//                                 scripts in an opaque (sandboxed) origin.
//
// Every route needs a page lease: a short-lived permission minted for a
// signed-in player by POST /api/page-lease.
import {verifyMapUser} from "./map-auth.mjs";
import {boundedJSON,readError} from "./reader-limit.mjs";
import {createReadBudget} from "./read-budget.mjs";
import {checkPageLease,leasePattern,mintPageLease} from "./page-lease.mjs";
import {publicMapURL} from "../src/public-map-url.mjs";

const MAX_HTML = 6 * 1024 * 1024;
const MAX_CSS = 2 * 1024 * 1024;
const MAX_BODY = 24 * 1024 * 1024;
const MAX_POST = 256 * 1024;
const MAX_LEASE_REQUESTS = 2500;
const nullBody = new Set([101, 204, 205, 304]);
const mintBudget = createReadBudget(Date.now, 8, 60);

const messages = {
  invalid_url: "Enter the URL of a public page that opens without signing in.",
  invalid_request: "Submit a public page URL.",
  login_required: "Sign in to import a page.",
  auth_unavailable: "Your sign-in could not be verified. Try again later.",
  origin_denied: "Open the page importer from the game.",
  reader_rate_limited: "Too many pages are being imported. Try again later.",
  lease_expired: "This page import expired. Import the page again.",
  method_not_allowed: "This request method is not supported.",
  source_denied: "This site cannot be opened through the game.",
  source_unavailable: "The site could not be reached. Try again later.",
  source_refused: "This site turns away automated visitors, so it cannot be read. Try another page.",
  source_missing: "That page does not exist on the site.",
  source_type: "That address is not a web page.",
  document_too_large: "The page exceeds the import size limit.",
  request_type: "Submit the URL as JSON.",
  proxy_unavailable: "The page reader is temporarily unavailable.",
};

const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Expose-Headers": "*",
};
// Anything served from /p/ or /api/asset that a browser opens as a document
// (HTML, SVG, XML…) runs in an opaque origin, never as the game.
const SANDBOX_ANY = "sandbox allow-scripts; frame-ancestors 'self'";
const SANDBOX_STATIC = "sandbox allow-same-origin; script-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; frame-ancestors 'self'";

const DROP_HEADERS = [
  "content-security-policy", "content-security-policy-report-only", "x-frame-options", "set-cookie",
  "strict-transport-security", "cross-origin-opener-policy", "cross-origin-embedder-policy",
  "cross-origin-resource-policy", "permissions-policy", "report-to", "nel", "alt-svc", "content-length",
  "content-encoding", "transfer-encoding", "connection", "keep-alive", "clear-site-data", "link",
  "refresh", "content-disposition", "service-worker-allowed", "origin-agent-cluster",
];

function failure(status, code, retry) {
  const body = {ok:false, code, status, error:messages[code] || messages.proxy_unavailable};
  if (Number.isSafeInteger(retry) && retry > 0) body.retryAfterSeconds = retry;
  return Response.json(body, {status, headers:{...securityHeaders, "Cache-Control":"no-store",
    "Content-Security-Policy":"default-src 'none'; sandbox",
    ...(body.retryAfterSeconds ? {"Retry-After":String(body.retryAfterSeconds)} : {})}});
}

function publicError(error) {
  if (Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599 && Object.hasOwn(messages, error.code))
    return failure(error.status, error.code, error.retry);
  if (error?.status === 401) return failure(401, "login_required");
  return failure(502, "source_unavailable");
}

// ---------------------------------------------------------------- targets

const hostPattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/;
const reservedSuffix = /(?:^|\.)(?:localhost|localdomain|local|lan|internal|intranet|home|corp|test|example|invalid|onion|arpa)$/i;
const appZones = /(?:^|\.)(?:chatgpt\.site|localnet|svc\.cluster\.local|localhost\.direct|localtest\.me|lvh\.me|sslip\.io|nip\.io)$/i;

// Any public http(s) host by name: no IP literals, ports, credentials,
// reserved names, or the game's own zone.
export function proxyTarget(input, gameHost, allowLocal = false) {
  let url;
  try { url = input instanceof URL ? new URL(input.href) : new URL(String(input)); }
  catch { throw readError(400, "invalid_url"); }
  const host = url.hostname.toLowerCase();
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw readError(400, "invalid_url");
  if (allowLocal && (host === "127.0.0.1" || host === "localhost")) return url;
  if (url.port || !hostPattern.test(host) || reservedSuffix.test(host) || appZones.test(host) ||
      (gameHost && (host === gameHost || host.endsWith("." + gameHost)))) throw readError(403, "source_denied");
  return url;
}

function resolve(href, base) {
  try { return new URL(href, base).href; } catch { return null; }
}

// HTMLRewriter hands attribute values over exactly as written, character
// references included ("load.php?a=1&amp;b=2"): decode them before using one as a URL.
const NAMED = {amp:"&", lt:"<", gt:">", quot:'"', apos:"'", nbsp:"\u00a0"};
export function attrText(v) {
  if (!v || !v.includes("&")) return v;
  return v.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));?/g, (m, d, x, name) => {
    if (d || x) {
      const n = d ? Number(d) : parseInt(x, 16);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : m;
    }
    const k = name.toLowerCase();
    return Object.hasOwn(NAMED, k) && (m.endsWith(";") || k === "amp") ? NAMED[k] : m;
  });
}

// ---------------------------------------------------------------- upstream

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
// Documents look like an ordinary top-level browser navigation: some sites
// skip server rendering for what looks like in-app navigation.
function upstreamHeaders(request, target, accept, doc = false) {
  const h = new Headers();
  h.set("user-agent", UA);
  h.set("accept", accept || request.headers.get("accept") || "*/*");
  h.set("accept-language", "en-US,en;q=0.9");
  if (doc) {
    h.set("upgrade-insecure-requests", "1");
    h.set("sec-fetch-dest", "document");
    h.set("sec-fetch-mode", "navigate");
    h.set("sec-fetch-site", "none");
    h.set("sec-fetch-user", "?1");
    h.set("sec-ch-ua", '"Chromium";v="142", "Google Chrome";v="142", "Not_A Brand";v="99"');
    h.set("sec-ch-ua-mobile", "?0");
    h.set("sec-ch-ua-platform", '"macOS"');
  } else h.set("referer", target.origin + "/");
  return h;
}

// The page's own request headers (an API's CSRF token, X-Requested-With…) go
// upstream; never the player's credentials, the browser's fetch metadata or
// the proxy's own headers.
const KEEP_OUT = /^(host|cookie|authorization|proxy-.*|origin|referer|user-agent|connection|keep-alive|content-length|transfer-encoding|accept-encoding|te|trailer|upgrade|priority|dnt|sec-.*|cf-.*|x-forwarded-.*|x-real-ip|true-client-ip|forwarded|via|x-playfield-.*)$/i;
function pageHeaders(request, into) {
  for (const [k, v] of request.headers) if (!KEEP_OUT.test(k)) into.set(k, v);
}
function cleanHeaders(src) {
  const h = new Headers(src);
  for (const k of DROP_HEADERS) h.delete(k);
  for (const [k, v] of Object.entries(securityHeaders)) h.set(k, v);
  return h;
}

async function readText(response, limit) {
  const declared = Number(response.headers.get("content-length"));
  if (declared > limit) { void response.body?.cancel().catch(() => {}); throw readError(413, "document_too_large"); }
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { void reader.cancel().catch(() => {}); throw readError(413, "document_too_large"); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out;
}

function decodeHtml(bytes, ct) {
  let cs = (ct.match(/charset=([\w-]+)/i) || [])[1];
  if (!cs) {
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
    cs = (head.match(/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i) || [])[1];
  }
  try { return new TextDecoder(cs || "utf-8").decode(bytes); }
  catch { return new TextDecoder("utf-8").decode(bytes); }
}

const escAttr = s => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
// Text replaced inside <style> is raw text: keep it from closing the element.
const rawStyle = s => s.replace(/<\/(style)/gi, "<\\/$1");

/** Rewrite url(...) and @import in a stylesheet so every reference is absolute and routed through mapper. */
function rewriteCss(css, base, mapper) {
  return css
    .replace(/url\(\s*(['"]?)([^'")]+?)\1\s*\)/gi, (m, q, ref) => {
      const r = ref.trim();
      if (/^(data:|blob:|#|about:)/i.test(r)) return m;
      const abs = resolve(r, base);
      return abs ? `url("${mapper(abs)}")` : m;
    })
    .replace(/@import\s+(['"])([^'"]+)\1/gi, (m, q, ref) => {
      const abs = resolve(ref, base);
      return abs ? `@import "${mapper(abs)}"` : m;
    });
}

// A style element's text can arrive in several chunks. Rewrite it once whole.
function styleText(fn) {
  let buffer = "";
  return {
    text(t) {
      buffer += t.text;
      if (!t.lastInTextNode) { t.remove(); return; }
      const whole = buffer;
      buffer = "";
      t.replace(rawStyle(fn(whole)), {html:true});
    },
  };
}

// ---------------------------------------------------------------- the handler

// `leases` replaces the D1 lease store (a standalone test deployment uses signed, stateless leases).
export function createPageProxy({fetch: upstream, Rewriter, db, agentPath, verify = verifyMapUser, allowLocal = false, now = Date.now, leases}) {
  const used = new Map();
  // Root-relative requests from a sandboxed page reach the game without a
  // Referer. Remember which site each client is reading for a short while.
  const recent = new Map();
  const clientKey = request => (request.headers.get("cf-connecting-ip") || "local") + "|" + (request.headers.get("user-agent") || "");

  async function leaseOK(lease) {
    if (!leasePattern.test(lease || "")) return false;
    if (!await (leases ? leases.check(lease, now()) : checkPageLease(db, lease, now()))) return false;
    const n = (used.get(lease) || 0) + 1;
    if (used.size > 4000) used.clear();
    used.set(lease, n);
    return n <= MAX_LEASE_REQUESTS;
  }

  const target = (input, gameHost) => proxyTarget(input, gameHost, allowLocal);

  async function fetchFollow(url, init, gameHost, hops = 6) {
    let current = url;
    for (let i = 0; i < hops; i++) {
      const res = await upstream(current.href, {...init, redirect:"manual"});
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) {
        void res.body?.cancel().catch(() => {});
        current = target(resolve(loc, current.href), gameHost);
        continue;
      }
      return {res, finalUrl:current};
    }
    throw readError(502, "source_unavailable");
  }

  async function mint(request, endpoint) {
    if (request.method !== "POST") return failure(405, "method_not_allowed");
    const origin = request.headers.get("Origin");
    if ((origin === null ? request.headers.get("X-Playfield-Frame") !== "1" : origin !== endpoint.origin) ||
        request.headers.get("Sec-Fetch-Site") === "cross-site") return failure(403, "origin_denied");
    if (request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json")
      return failure(415, "request_type");
    if (!/^Bearer [^\s]{1,16384}$/i.test(request.headers.get("Authorization") ?? "")) return failure(401, "login_required");
    const active = AbortSignal.any([request.signal, AbortSignal.timeout(10000)]);
    try {
      const uid = await verify(request);
      if (typeof uid !== "string" || !uid) throw readError(401, "login_required");
      const input = await boundedJSON(request, 8192, active, readError(400, "invalid_request"));
      if (!input || typeof input.url !== "string") throw readError(400, "invalid_request");
      let url;
      try { url = publicMapURL(input.url); } catch { throw readError(400, "invalid_url"); }
      target(url, endpoint.hostname);
      const wait = mintBudget.take(uid);
      if (wait) throw readError(429, "reader_rate_limited", undefined, wait);
      if (!db && !leases) throw readError(503, "proxy_unavailable");
      const {lease, expires} = leases ? await leases.mint(uid, now()) : await mintPageLease(db, uid, now());
      return Response.json({ok:true, lease, url:url.href, expires},
        {headers:{...securityHeaders, "Cache-Control":"no-store", "Content-Security-Policy":"default-src 'none'; sandbox"}});
    } catch (error) {
      return publicError(error);
    }
  }

  // ------------------------------------------------------------ /api/page
  async function apiPage(request, url) {
    const lease = url.searchParams.get("lease");
    if (!await leaseOK(lease)) return failure(403, "lease_expired");
    const start = target(url.searchParams.get("url"), url.hostname);
    const {res, finalUrl} = await fetchFollow(start, {
      headers: upstreamHeaders(request, start, "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8", true),
    }, url.hostname);
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      const code = [404, 410].includes(res.status) ? "source_missing" : [401, 403, 419, 429, 451].includes(res.status) ? "source_refused" : "source_unavailable";
      return failure(502, code);
    }
    const ct = res.headers.get("content-type") || "";
    if (!/html|xml/i.test(ct)) { void res.body?.cancel().catch(() => {}); return failure(415, "source_type"); }
    let html = decodeHtml(await readText(res, MAX_HTML), ct);
    if (!/<head[\s>]/i.test(html)) {
      html = /<html[^>]*>/i.test(html) ? html.replace(/<html[^>]*>/i, m => m + "<head></head>") : "<head></head>" + html;
    }
    // The page's own <base href> (resolved against the final URL) wins.
    const ownBase = html.match(/<base\b[^>]*\bhref\s*=\s*(["']?)([^"'\s>]+)\1/i);
    let base = (ownBase && resolve(attrText(ownBase[2]), finalUrl.href)) || finalUrl.href;
    if (!/^https?:/i.test(base)) base = finalUrl.href;
    const assetUrl = abs => `${url.origin}/api/asset?lease=${lease}&url=${encodeURIComponent(abs)}`;
    const stripLazy = el => {
      el.removeAttribute("loading");
      for (const a of ["data-src", "data-lazy-src", "data-original", "data-lazy"]) {
        const v = el.getAttribute(a);
        if (v && !/^data:/.test(v)) {
          const src = el.getAttribute("src") || "";
          if (!src || /^data:|blank|placeholder|spacer|pixel\.gif|lazy/i.test(src)) el.setAttribute("src", v);
          break;
        }
      }
      const dss = el.getAttribute("data-srcset");
      if (dss && !el.getAttribute("srcset")) el.setAttribute("srcset", dss);
    };
    const out = new Rewriter()
      .on("head", {element(el) { el.prepend(`<base href="${escAttr(base)}">\n<meta charset="utf-8">\n<meta name="referrer" content="no-referrer">`, {html:true}); }})
      .on("base", {element: el => el.remove()})
      .on("meta", {element(el) {
        const he = (el.getAttribute("http-equiv") || "").toLowerCase();
        if (["content-security-policy", "refresh", "x-frame-options", "content-type", "set-cookie"].includes(he) || el.getAttribute("charset") !== null ||
            (el.getAttribute("name") || "").toLowerCase() === "referrer") el.remove();
      }})
      .on("script", {element: el => el.remove()})
      .on("link", {element(el) {
        const rel = (el.getAttribute("rel") || "").toLowerCase();
        const href = attrText(el.getAttribute("href"));
        if (!href) return;
        const abs = resolve(href, base);
        if (!abs) return;
        if (/\bstylesheet\b/.test(rel) || (rel.includes("preload") && (el.getAttribute("as") || "") === "style")) {
          el.setAttribute("rel", "stylesheet");
          el.setAttribute("href", assetUrl(abs));
          el.removeAttribute("integrity");
          el.removeAttribute("crossorigin");
          // The "print, then onload=all" async-CSS trick needs a script; apply it directly.
          if ((el.getAttribute("media") || "") === "print" && el.getAttribute("onload")) el.setAttribute("media", "all");
        } else el.remove();
      }})
      .on("style", styleText(css => css.replace(/@import\s+(url\()?\s*(['"]?)([^'")\s;]+)\2\s*\)?/gi, (m, u, q, ref) => {
        const abs = resolve(ref, base);
        return abs ? `@import url("${assetUrl(abs)}")` : m;
      })))
      .on("img", {element: stripLazy})
      .on("source", {element: stripLazy})
      .on("iframe, frame, object, embed, portal", {element: el => { el.removeAttribute("src"); el.removeAttribute("data"); }})
      .transform(new Response(html, {headers:{"content-type":"text/html; charset=utf-8"}}));
    const h = new Headers();
    h.set("content-type", "text/html; charset=utf-8");
    h.set("content-security-policy", SANDBOX_STATIC);
    h.set("cache-control", "no-store");
    h.set("referrer-policy", "no-referrer");
    for (const [k, v] of Object.entries(securityHeaders)) h.set(k, v);
    h.set("x-final-url", finalUrl.href);
    return new Response(out.body, {status:200, headers:h});
  }

  // ------------------------------------------------------------ /api/asset
  async function apiAsset(request, url) {
    const lease = url.searchParams.get("lease");
    if (!await leaseOK(lease)) return failure(403, "lease_expired");
    const start = target(url.searchParams.get("url"), url.hostname);
    const {res, finalUrl} = await fetchFollow(start, {headers:upstreamHeaders(request, start)}, url.hostname);
    const h = cleanHeaders(res.headers);
    for (const [k, v] of Object.entries(CORS)) h.set(k, v);
    h.set("content-security-policy", SANDBOX_ANY);
    h.set("cache-control", "public, max-age=3600");
    const ct = h.get("content-type") || "";
    if ((/text\/css/i.test(ct) || /\.css$/i.test(finalUrl.pathname)) && !nullBody.has(res.status)) {
      const css = new TextDecoder().decode(await readText(res, MAX_CSS));
      h.set("content-type", "text/css; charset=utf-8");
      return new Response(rewriteCss(css, finalUrl.href, abs => `${url.origin}/api/asset?lease=${lease}&url=${encodeURIComponent(abs)}`), {status:res.status, headers:h});
    }
    return passBody(res, h, request);
  }

  function passBody(res, h, request) {
    const ct = (h.get("content-type") || "").toLowerCase();
    if (nullBody.has(res.status)) {
      void res.body?.cancel().catch(() => {});
      return new Response(null, {status:res.status, headers:h});
    }
    // The page's own players never get sound or film: the game reads one
    // frame of a video itself, with a plain fetch.
    const dest = request?.headers.get("sec-fetch-dest") || "";
    const media = /^(video|audio|track)$/.test(dest) || request?.headers.has("range");
    if (/^audio\//.test(ct) || (/^video\//.test(ct) && media) || Number(res.headers.get("content-length")) > MAX_BODY) {
      void res.body?.cancel().catch(() => {});
      return new Response(null, {status:204, headers:h});
    }
    return new Response(res.body, {status:res.status, headers:h});
  }

  // ------------------------------------------------------------ /p/ (live pages)
  async function proxyPath(request, url) {
    const m = url.pathname.match(/^\/p\/([0-9a-f]{64})\/(https?)\/([^/]+)(\/.*)?$/);
    if (!m) return failure(400, "invalid_url");
    if (!await leaseOK(m[1])) return failure(403, "lease_expired");
    return proxyTargetResponse(request, m[1], target(`${m[2]}://${m[3]}${m[4] || "/"}${url.search}`, url.hostname), url);
  }

  async function proxyTargetResponse(request, lease, dest, url) {
    const origin = url.origin, gameHost = url.hostname;
    // Browsers without Fetch Metadata: a navigation asks for HTML.
    const kind = request.headers.get("sec-fetch-dest") ??
      (/text\/html/.test(request.headers.get("accept") || "") ? "iframe" : "");
    const isNav = request.method === "GET" && (kind === "iframe" || kind === "frame" || kind === "document");
    if (!["GET", "HEAD", "POST"].includes(request.method)) return failure(405, "method_not_allowed");
    const init = {method:request.method, headers:upstreamHeaders(request, dest, null, isNav)};
    if (!isNav) {
      pageHeaders(request, init.headers);
      if (request.headers.has("origin")) init.headers.set("origin", dest.origin);
    }
    if (request.method === "POST") {
      const body = await readText(request, MAX_POST);
      init.body = body;
      const ct = request.headers.get("content-type");
      if (ct) init.headers.set("content-type", ct);
    }
    const res = await upstream(dest.href, {...init, redirect:"manual"});
    const prefix = `/p/${lease}/${dest.protocol.slice(0, -1)}/${dest.host}`;
    const proxyUrl = abs => {
      try {
        const u = target(abs, gameHost);
        return `${origin}/p/${lease}/${u.protocol.slice(0, -1)}/${u.host}${u.pathname}${u.search}`;
      } catch { return null; }
    };

    // Keep redirects inside the proxy so relative URLs keep resolving under /p/.
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      void res.body?.cancel().catch(() => {});
      const next = proxyUrl(resolve(res.headers.get("location"), dest.href));
      if (!next) return failure(403, "source_denied");
      return new Response(null, {status:res.status, headers:{...CORS, ...securityHeaders, location:next}});
    }
    if (isNav || request.method !== "POST") remember(request, lease, dest);

    const h = cleanHeaders(res.headers);
    for (const [k, v] of Object.entries(CORS)) h.set(k, v);
    h.set("content-security-policy", SANDBOX_ANY);
    const ct = h.get("content-type") || "";
    const isDoc = /text\/html|application\/xhtml/i.test(ct);
    // Every URL on the target's own origin becomes an absolute /p/ path, relative
    // ones included, so the document no longer depends on its own address (the
    // agent then shows the page its real path).
    let docBase = dest.href;
    const rr = v => {
      if (!v) return v;
      const t = v.trim();
      if (!t || /^(data:|blob:|javascript:|mailto:|tel:|about:|#)/i.test(t)) return v;
      if (t.startsWith("/p/")) return v;
      let u;
      try { u = new URL(t, docBase); } catch { return v; }
      if (u.origin !== dest.origin) return t.startsWith("//") ? u.href : v;
      return prefix + u.pathname + u.search + u.hash;
    };
    if (/text\/css/i.test(ct) && !nullBody.has(res.status)) {
      const css = new TextDecoder().decode(await readText(res, MAX_CSS))
        .replace(/url\(\s*(['"]?)(\/[^/'")][^'")]*)\1\s*\)/gi, (m, q, ref) => `url("${prefix + ref}")`)
        .replace(/@import\s+(['"])(\/[^/'"][^'"]*)\1/gi, (m, q, ref) => `@import "${prefix + ref}"`);
      if (!h.has("cache-control")) h.set("cache-control", "public, max-age=3600");
      return new Response(css, {status:res.status, headers:h});
    }
    if (!isDoc || nullBody.has(res.status)) {
      if (!h.has("cache-control")) h.set("cache-control", "public, max-age=3600");
      return passBody(res, h, request);
    }
    // The proxied path holds the import's lease: never send it to other sites.
    h.set("referrer-policy", "no-referrer");
    h.set("cache-control", "no-store");
    const html = new Response(await readText(res, MAX_HTML), {status:res.status, headers:h});
    // Stylesheets, preloads and scripts from other hosts (a site's static CDN) go
    // through /p/ too: loaded straight from the sandboxed frame their CORS checks see
    // a "null" origin and fail, and the page is left without its CSS and code.
    const rrSub = v => {
      const n = rr(v);
      if (n !== v || !v) return n;
      const t = v.trim();
      let u;
      try { u = new URL(t, docBase); } catch { return v; }
      if (!/^https?:$/.test(u.protocol) || u.origin === dest.origin) return n;
      return `/p/${lease}/${u.protocol.slice(0, -1)}/${u.host}${u.pathname}${u.search}${u.hash}`;
    };
    const SUBRESOURCE = /\b(stylesheet|preload|modulepreload|prefetch)\b/i;
    const rrSrcset = v => v.split(",").map(part => { const t = part.trim().split(/\s+/); t[0] = rr(t[0]); return t.join(" "); }).join(", ");
    const rrCss = v => v.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, q, ref) => `url("${rr(ref)}")`);
    const attr = (name, fn = rr) => ({element(el) { const v = el.getAttribute(name); if (v) { const n = fn(v); if (n !== v) el.setAttribute(name, n); } }});
    let rw = new Rewriter()
      .on("base[href]", {element(el) {
        try { docBase = new URL(el.getAttribute("href"), dest).href; } catch {}
        el.setAttribute("href", rr(el.getAttribute("href")));
      }})
      .on("[src]", attr("src"))
      .on("link[href], a[href], area[href]", attr("href"))
      .on("link[href]", {element(el) {
        if (!SUBRESOURCE.test(el.getAttribute("rel") || "")) return;
        const v = el.getAttribute("href"), n = rrSub(v);
        if (n !== v) el.setAttribute("href", n);
      }})
      .on("script[src]", attr("src", rrSub))
      .on("[srcset]", attr("srcset", rrSrcset))
      .on("form[action]", attr("action"))
      .on("video[poster]", attr("poster"))
      .on("object[data]", attr("data"))
      .on("[style]", attr("style", rrCss))
      .on("link[integrity], script[integrity]", {element: el => el.removeAttribute("integrity")})
      .on("style", styleText(css => rrCss(css).replace(/@import\s+(['"])([^'"]+)\1/gi, (m, q, ref) => `@import "${rr(ref)}"`)))
      .on("meta", {element(el) {
        const he = (el.getAttribute("http-equiv") || "").toLowerCase();
        if (["content-security-policy", "refresh", "set-cookie"].includes(he) || (el.getAttribute("name") || "").toLowerCase() === "referrer") el.remove();
      }});
    if (kind !== "iframe" && kind !== "frame") return rw.transform(html);
    const tag = `<script src="${origin}${agentPath}"></script>`;
    let injected = false;
    return rw
      .on("head", {element(el) { if (!injected) el.prepend(tag, {html:true}); injected = true; }})
      .on("body", {element(el) { if (!injected) el.prepend(tag, {html:true}); injected = true; }})
      .on("img", {element: el => el.removeAttribute("loading")})
      .onDocument({end(end) { if (!injected) end.append(tag, {html:true}); }})
      .transform(html);
  }

  function remember(request, lease, dest) {
    if (recent.size > 5000) recent.clear();
    recent.set(clientKey(request), {lease, base:dest.origin, t:now()});
  }

  /** A root-relative request with no Referer from a sandboxed page: the site this client read last. */
  async function recentRequest(request, url) {
    if (request.headers.get("referer") || (request.headers.get("sec-fetch-site") || "") !== "cross-site") return null;
    if (url.pathname === "/" || url.pathname === "/favicon.ico") return null;
    const r = recent.get(clientKey(request));
    if (!r || now() - r.t > 120000 || !await leaseOK(r.lease)) return null;
    try {
      return await proxyTargetResponse(request, r.lease, target(r.base + url.pathname + url.search, url.hostname), url);
    } catch (error) { return publicError(error); }
  }

  async function handle(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (path === "/api/page-lease") return await mint(request, url);
      if (request.method === "OPTIONS") return new Response(null, {status:204, headers:CORS});
      if (path === "/api/page") return await apiPage(request, url);
      if (path === "/api/asset") return await apiAsset(request, url);
      if (path.startsWith("/p/")) return await proxyPath(request, url);
    } catch (error) {
      return publicError(error);
    }
    return null;
  }

  return {handle, recentRequest};
}

export function isProxyRoute(path) {
  return path === "/api/page-lease" || path === "/api/page" || path === "/api/asset" || path.startsWith("/p/");
}
