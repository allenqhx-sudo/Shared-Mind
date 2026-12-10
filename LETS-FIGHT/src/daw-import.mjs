// URL or file -> room map, copying the page the way Sprite Fusion's "Destroy
// Any Website" does:
//
//  1. live:   the page runs its own scripts through the page proxy in a hidden,
//             sandboxed frame. An injected agent waits for the page to settle,
//             reveals streamed server-rendered content, and reads every glyph.
//  2. static: when the live page fails or comes out thin, the server's
//             script-free copy is laid out in a hidden frame and read the same way.
//
// The game's own editions are read from the game's origin, and local files are
// laid out offline. All four end in the same extractor and converter.
import {extract,settle,metaViewportWidth} from "./daw-extract.mjs";
import {serialToMap} from "./daw-scene.mjs";
import {pastedMapURL,publicMapURL} from "./public-map-url.mjs";
import {EDITION_URL} from "./default-edition.mjs";
import {SCRIPT_DEMO_URL} from "./script-demo.mjs";
import {checkedMap} from "./firebase-room.mjs";
import {checkedScene} from "./room-scene.mjs";
import {sealDocumentMap} from "./import-map.mjs";
import {LOCAL_HTML_SOURCE,localDocumentKind,readLocalHTML,redactLocalFields,scrubLocalStyles} from "./map-input.mjs";

// How far down a page is read. Destroy Any Website reads 2600 px by default and
// up to a pixel budget for its featured sites: max(2600, min(cap, 1680*3*2600*3 /
// (layoutW * s * s))), s being its 2 px destruction grid scaled to the screen,
// with cap 8000. The game uses that featured-site budget for every page.
export const MAX_CAPTURE_HEIGHT = 8000;
const MIN_CAPTURE_HEIGHT = 2600;
export function captureHeight(layoutW, dpr = 1) {
  const pe = Math.max(1, Math.min(3, Number(dpr) || 1));
  const s = Math.max(1, Math.round(2 * pe * (960 / layoutW))) / 2;
  return Math.round(Math.max(MIN_CAPTURE_HEIGHT, Math.min(MAX_CAPTURE_HEIGHT, (1680 * 3 * 2600 * 3) / (layoutW * s * s))));
}
const MAX_GLYPHS = 26000;
const ALIVE_MS = 25000, LIVE_MS = 60000, STATIC_MS = 30000;

const invalid = () => Error("The page returned an invalid map. Try a different website.");
function serviceError(status, data, retry) {
  const text = typeof data?.error === "string" && data.error.trim() ? data.error.trim().slice(0, 300) : "The website could not be opened.";
  const seconds = retry ?? data?.retryAfterSeconds;
  return Object.assign(Error(text), {name: "SourceError", status, code: typeof data?.code === "string" ? data.code : undefined,
    retryAfterSeconds: Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : undefined});
}
async function errorBody(response) {
  try {
    if ((response.headers.get("Content-Type") || "").includes("application/json")) return await response.json();
  } catch { /* no details */ }
  void response.body?.cancel().catch(() => {});
}
const retryAfter = response => {
  const v = Number(response.headers.get("Retry-After"));
  return Number.isSafeInteger(v) && v > 0 ? v : undefined;
};

function layoutFor(viewport) {
  const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
  return {layoutW: viewport.width, viewH: viewport.height, maxH: captureHeight(viewport.width, dpr), maxGlyphs: MAX_GLYPHS};
}
/**
 * Destroy Any Website's rule for <meta name=viewport width=N>: it only widens a
 * window narrower than 1024 px (to at most 1024); a desktop window keeps its own
 * width. (Obeying Wikipedia's width=1120 squeezed its columns.) The game's
 * windows are at least 1100 px, so in practice the page keeps the window width.
 */
export function widthFor(metaW, opts) {
  return opts.layoutW < 1024 && metaW > opts.layoutW ? {layoutW: Math.min(1024, metaW)} : null;
}

function hiddenFrame(w, h, sandbox) {
  const f = document.createElement("iframe");
  f.setAttribute("sandbox", sandbox);
  f.setAttribute("aria-hidden", "true");
  f.referrerPolicy = "no-referrer";
  f.tabIndex = -1;
  Object.assign(f.style, {position: "fixed", left: "0px", top: "0px", width: w + "px", height: h + "px", border: "0",
    opacity: "0.001", pointerEvents: "none", zIndex: "-10"});
  return f;
}
const frame2 = () => new Promise(r => { let d = false; const go = () => { if (!d) { d = true; r(); } }; setTimeout(go, 160); requestAnimationFrame(() => requestAnimationFrame(go)); });
function abortable(signal, ms, message) {
  const timeout = AbortSignal.timeout(ms);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  return {signal: combined, timedOut: () => timeout.aborted, message};
}

// ---------------------------------------------------------------- the lease

async function pageLease(url, getIdToken, signal) {
  const token = await getIdToken();
  signal?.throwIfAborted();
  if (typeof token !== "string" || !token.trim()) throw Error("Sign in again to import a website.");
  const response = await fetch("/api/page-lease", {
    method: "POST", mode: "same-origin", redirect: "error", credentials: "omit", cache: "no-store", referrerPolicy: "strict-origin",
    headers: {"Content-Type": "application/json", "X-Playfield-Frame": "1", Authorization: "Bearer " + token},
    body: JSON.stringify({url}), signal,
  });
  if (!response.ok) throw serviceError(response.status, await errorBody(response), retryAfter(response));
  const data = await response.json().catch(() => null);
  if (!data || typeof data.lease !== "string" || !/^[0-9a-f]{64}$/.test(data.lease)) throw invalid();
  return data.lease;
}

// ---------------------------------------------------------------- live mode

function proxiedPath(lease, url) {
  const u = new URL(url);
  return `/p/${lease}/${u.protocol.slice(0, -1)}/${u.host}${u.pathname}${u.search}${u.hash}`;
}

function loadLive(src, opts, signal, onProgress) {
  const frame = hiddenFrame(opts.layoutW, opts.viewH, "allow-scripts");
  return new Promise((resolve, reject) => {
    let alive = false, finished = false;
    const done = (error, level) => {
      if (finished) return;
      finished = true;
      removeEventListener("message", onMessage);
      signal?.removeEventListener("abort", stop);
      clearTimeout(t1); clearTimeout(t2);
      frame.remove();
      if (error) reject(error); else resolve(level);
    };
    const stop = () => done(signal.reason);
    const onMessage = e => {
      if (e.source !== frame.contentWindow || e.origin !== "null") return;
      const d = e.data;
      if (!d || typeof d.type !== "string") return;
      if (d.type === "daw:alive") {
        if (alive) return;
        alive = true;
        frame.contentWindow.postMessage({type: "daw:extract", opts, askWidth: true}, "*");
      } else if (d.type === "daw:width") {
        const nw = widthFor(Number(d.width) || 0, opts);
        if (nw) { opts = {...opts, ...nw}; frame.style.width = opts.layoutW + "px"; }
        frame.contentWindow.postMessage({type: "daw:resized", opts}, "*");
      } else if (d.type === "daw:progress") onProgress?.(Number(d.p) || 0);
      else if (d.type === "daw:level" && d.level && typeof d.level === "object") done(null, d.level);
      else if (d.type === "daw:error") done(Error(typeof d.message === "string" ? d.message.slice(0, 200) : "page error"));
    };
    addEventListener("message", onMessage);
    signal?.addEventListener("abort", stop, {once: true});
    const t1 = setTimeout(() => { if (!alive) done(Error("the page never started")); }, ALIVE_MS);
    const t2 = setTimeout(() => done(Error("timed out")), LIVE_MS);
    frame.src = src;
    document.body.append(frame);
  });
}

// ---------------------------------------------------------------- static mode

async function loadStatic(pageUrl, lease, opts, signal) {
  const response = await fetch(`/api/page?lease=${lease}&url=${encodeURIComponent(pageUrl)}`,
    {credentials: "omit", cache: "no-store", signal});
  if (!response.ok) throw serviceError(response.status, await errorBody(response), retryAfter(response));
  const html = await response.text();
  const finalUrl = response.headers.get("x-final-url") || pageUrl;
  return readFrameDocument({srcdoc: html}, "allow-same-origin", opts, signal, async doc => {
    // content that a script would have revealed
    for (const el of doc.querySelectorAll("[style*='visibility: hidden'],[style*='visibility:hidden']")) if (el.children.length) el.style.visibility = "visible";
  }, {pageUrl: finalUrl, origin: location.origin, lease});
}

// One hidden frame in the game's own origin: the page's scripts either never
// run (static copies and local files) or are the game's own (editions).
async function readFrameDocument(source, sandbox, opts, signal, prepare, extra) {
  const frame = hiddenFrame(opts.layoutW, opts.viewH, sandbox);
  const limit = abortable(signal, STATIC_MS);
  try {
    const loaded = new Promise((resolve, reject) => {
      frame.addEventListener("load", () => resolve(), {once: true});
      limit.signal.addEventListener("abort", () => reject(limit.timedOut() ? Error("The page could not be laid out.") : signal.reason), {once: true});
    });
    if (source.srcdoc !== undefined) frame.srcdoc = source.srcdoc;
    else frame.src = source.src;
    document.body.append(frame);
    await loaded;
    const doc = frame.contentDocument, win = frame.contentWindow;
    if (!doc?.documentElement) throw Error("The page could not be laid out.");
    if (source.quiet) await quietDocument(doc, limit.signal);
    const nw = widthFor(metaViewportWidth(doc), opts);
    if (nw) {
      opts = {...opts, ...nw};
      frame.style.width = opts.layoutW + "px";
      await frame2();
    }
    await prepare?.(doc, win);
    await settle(doc, win, opts);
    limit.signal.throwIfAborted();
    return await extract(doc, win, {...opts, ...extra});
  } finally {
    frame.remove();
  }
}

// Client-rendered pages keep building after "load": wait for a quiet DOM.
function quietDocument(doc, signal) {
  return new Promise(resolve => {
    const start = Date.now();
    let last = Date.now();
    const observer = new MutationObserver(() => { last = Date.now(); });
    try { observer.observe(doc.documentElement, {childList: true, subtree: true, attributes: true, characterData: true}); } catch { /* not observable */ }
    const tick = () => {
      const text = (doc.body?.innerText || "").length;
      if (signal.aborted || (Date.now() - last > 700 && (text > 40 || Date.now() - start > 3000)) || Date.now() - start > 9000) {
        observer.disconnect();
        resolve();
      } else setTimeout(tick, 150);
    };
    setTimeout(tick, 300);
  });
}

const richness = level => (level?.glyphs?.length || 0) + (level?.paints?.length || 0);

// ---------------------------------------------------------------- entry points

const ownPages = () => new Map([EDITION_URL, SCRIPT_DEMO_URL].map(url => [url, new URL(url).pathname]));

/** Import a public website. Returns {map, partial, scriptsRan}. */
export async function importPageMap(input, {getIdToken, viewport, signal, onPhase}) {
  signal?.throwIfAborted();
  const requested = pastedMapURL(input, false).href;
  const opts = layoutFor(viewport);
  const own = ownPages().get(requested);
  let level, mode, lease = null;
  if (own) {
    // The game's own editions: read from this origin, with their own scripts.
    onPhase?.("running");
    level = await readFrameDocument({src: own, quiet: true}, "allow-scripts allow-same-origin", opts, signal, null,
      {pageUrl: new URL(own, location.origin).href, origin: location.origin, lease: null});
    mode = "scripts";
  } else {
    onPhase?.("reading");
    lease = await pageLease(requested, getIdToken, signal);
    onPhase?.("running");
    let liveError;
    try {
      level = await loadLive(proxiedPath(lease, requested), {...opts}, signal);
      mode = "scripts";
      if (richness(level) < 8) level = null;
    } catch (error) {
      signal?.throwIfAborted();
      liveError = error;
      level = null;
    }
    if (!level) {
      onPhase?.("static");
      try {
        level = await loadStatic(requested, lease, {...opts}, signal);
        mode = "static";
      } catch (error) {
        signal?.throwIfAborted();
        if (error?.name === "SourceError") throw error;
        throw Object.assign(Error("The website could not be opened."), {name: "SourceError", status: 502, cause: liveError || error});
      }
    } else if ((level.glyphs?.length || 0) < 150) {
      // A thin live result often means the page's own scripts broke in the sandbox: compare with the static copy.
      try {
        const copy = await loadStatic(requested, lease, {...opts}, signal);
        if (richness(copy) > richness(level) * 1.5) { level = copy; mode = "static"; }
      } catch { signal?.throwIfAborted(); }
    }
  }
  if (richness(level) < 8) throw Object.assign(Error("This page has nothing to build a map from. Try a different website."), {name: "SourceError", status: 422});
  onPhase?.("layout");
  const {map, partial} = await serialToMap(level, {
    source: requested, origin: location.origin, lease, offline: false, local: false,
    viewportWidth: opts.layoutW, signal,
  });
  const {map: valid, dropped} = await accept(map);
  return {map: valid, dropped, partial, scriptsRan: mode === "scripts", fallback: mode === "static"};
}

// The room accepts only strictly valid paint. If the copied page produced a
// node, picture or font the room rejects, leave out just that piece.
export async function repairMap(map) {
  try { checkedMap(map); return {map, dropped: []}; } catch { /* find the piece */ }
  const tileIds = new Set(map.tiles.map(t => t.id));
  const probe = {kind: "box", tag: "div", x: 0, y: 0, w: 1, h: 1, bg: "#000000"};
  const passes = scene => { try { checkedScene(scene, tileIds); return true; } catch { return false; } };
  const base = {...map.scene, nodes: [probe]};
  delete base.fonts;
  const dropped = [];
  let images = map.scene.images, nodes = map.scene.nodes;
  if (!passes({...base, images})) {
    const keep = new Map();
    images.forEach((uri, i) => { if (passes({...base, images: [uri]})) keep.set(i, keep.size); else dropped.push({image: i}); });
    images = images.filter((_, i) => keep.has(i));
    nodes = nodes.filter(n => n.kind !== "image" || keep.has(n.image)).map(n => (n.kind === "image" ? {...n, image: keep.get(n.image)} : n));
  }
  const good = [];
  nodes.forEach((n, i) => { if (passes({...base, images, nodes: [n]})) good.push(n); else dropped.push({node: i, value: JSON.stringify(n).slice(0, 400)}); });
  const scene = {...map.scene, images, nodes: good};
  if (scene.fonts && !passes({...base, images, fonts: scene.fonts})) { delete scene.fonts; dropped.push({fonts: true}); }
  if (dropped.length) console.warn("[playfield] left out of the room:", dropped);
  const sealed = await sealDocumentMap(map.source, map.title, map.tiles, scene);
  checkedMap(sealed);
  return {map: sealed, dropped};
}

async function accept(map) {
  const {map: valid, dropped} = await repairMap(map);
  if (valid.source !== LOCAL_HTML_SOURCE && publicMapURL(valid.source).href !== valid.source) throw invalid();
  return {map: valid, dropped};
}

/** Import a local .html file or Safari .webarchive. Nothing is fetched from the network. */
export async function importLocalPageMap(file, {viewport, signal} = {}) {
  const kind = localDocumentKind(file);
  const source = kind === "archive" ? await (await import("./safari-archive.mjs")).readSafariArchive(file) : await readLocalHTML(file);
  const parsed = new DOMParser().parseFromString(source.html, "text/html");
  redactLocalFields(parsed);
  source.prepareArchive?.(parsed.documentElement);
  for (const el of parsed.querySelectorAll("script,base,meta[http-equiv],iframe,frame,object,embed,link:not([rel~=stylesheet i])")) el.remove();
  const policy = parsed.createElement("meta");
  policy.setAttribute("http-equiv", "Content-Security-Policy");
  policy.setAttribute("content", "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'");
  parsed.head.prepend(policy);
  const html = "<!doctype html>" + parsed.documentElement.outerHTML;
  const opts = layoutFor(viewport || {width: 1100, height: 720});
  const level = await readFrameDocument({srcdoc: html}, "allow-same-origin", opts, signal, doc => { scrubLocalStyles(doc); },
    {pageUrl: "about:srcdoc", origin: null, lease: null});
  if (richness(level) < 8) throw Error("This file has nothing to build a map from. Choose a different page.");
  const headings = (level.glyphs || []).filter(g => level.styles?.[g.s]?.heading);
  const firstHeading = headings.length ? headings.filter(g => g.t === headings[0].t).map(g => (g.sp ? " " : "") + g.ch).join("").trim() : "";
  const {map} = await serialToMap(level, {source: LOCAL_HTML_SOURCE, origin: null, lease: null, offline: true, local: true,
    viewportWidth: opts.layoutW, signal, title: firstHeading.slice(0, 80) || "Local page"});
  return (await accept(map)).map;
}
