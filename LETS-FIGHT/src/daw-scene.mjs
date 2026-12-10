// Extracted page ("serial level", see daw-extract.mjs) -> Playfield room map.
// The page was copied glyph by glyph in a real browser frame. Here each
// paint becomes a scene node, consecutive glyphs of one text node and line
// become a text run that keeps every glyph's measured position, and images
// and web fonts are fetched once more through the page proxy and frozen
// into the room.
import {normalizePageLayout} from "./page-viewport.mjs";
import {layoutDocumentPlatforms} from "./import-map-layout.mjs";
import {finishDocumentMap} from "./import-map.mjs";
import {fullPageLimits} from "./room-scene.mjs";
import {encodePageRaster} from "./page-raster.mjs";
import {embeddedRaster,localScene} from "./map-input.mjs";
import {pageImageBytes} from "./map-raster.mjs";
import {fontFileLimits,validFontBytes,validFontDescriptor,fontListFits} from "./page-font-format.mjs";

const tags = new Set("main section article div header footer aside nav figure figcaption h1 h2 h3 h4 h5 h6 p a span b i em strong small label blockquote ul ol li dl dt dd br hr img table thead tbody tr th td pre code time".split(" "));
const families = ["serif", "sans-serif", "monospace", "Arial", "Georgia", "Verdana", "Tahoma", "Times New Roman", "Helvetica", "Helvetica Neue", "Courier New", "system-ui"];
const familyByName = new Map(families.map(f => [f.toLowerCase(), f]));
const genericAliases = new Map([
  ["ui-serif", "serif"], ["ui-sans-serif", "sans-serif"], ["ui-monospace", "monospace"], ["-apple-system", "system-ui"],
  ["blinkmacsystemfont", "system-ui"], ["segoe ui", "system-ui"], ["cursive", "serif"], ["fantasy", "sans-serif"],
  ["menlo", "monospace"], ["monaco", "monospace"], ["consolas", "monospace"], ["sf mono", "monospace"], ["courier", "monospace"],
  ["times", "serif"], ["roboto", "sans-serif"],
]);

const finite = (v, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r2 = v => Math.round(v * 100) / 100;
const cA = c => c >>> 24, cR = c => (c >>> 16) & 255, cG = c => (c >>> 8) & 255, cB = c => c & 255;
const packed = v => (Number.isInteger(v) && v >= 0 && v <= 0xffffffff ? v : null);
const hx = n => n.toString(16).padStart(2, "0");
const hex6 = c => "#" + hx(cR(c)) + hx(cG(c)) + hx(cB(c));
function inkHex(c, mul = 1) {
  const a = Math.round(clamp(cA(c) * mul, 0, 255));
  return a >= 254 ? hex6(c) : hex6(c) + hx(a);
}
function over(top, under, mul = 1) {
  const a = (cA(top) / 255) * mul;
  const mix = (t, u) => Math.round(u * (1 - a) + t * a);
  return ((255 << 24) | (mix(cR(top), cR(under)) << 16) | (mix(cG(top), cG(under)) << 8) | mix(cB(top), cB(under))) >>> 0;
}
const SHADE = 0x59000000; // rgba(0,0,0,.35)
const clean = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n).trim();
const tagOf = (t, fallback = "div") => (typeof t === "string" && tags.has(t) ? t : fallback);

function rectOf(o) {
  const x = finite(o?.x, NaN), y = finite(o?.y, NaN), w = finite(o?.w, NaN), h = finite(o?.h, NaN);
  return [x, y, w, h].every(Number.isFinite) && w >= 0 && h >= 0 ? {x, y, w, h} : null;
}
function intersect(a, b) {
  if (!a) return b; if (!b) return a;
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  return {x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y};
}
const empty = r => !r || r.w <= 0.25 || r.h <= 0.25;
function insets(node, visible) {
  const top = r2(visible.y - node.y), left = r2(visible.x - node.x);
  const bottom = r2(node.y + node.h - visible.y - visible.h), right = r2(node.x + node.w - visible.x - visible.w);
  if (top <= 0.01 && left <= 0.01 && bottom <= 0.01 && right <= 0.01) return undefined;
  const clip = [Math.max(0, top), Math.max(0, right), Math.max(0, bottom), Math.max(0, left)];
  if (clip[0] + clip[2] >= node.h - 0.05 || clip[1] + clip[3] >= node.w - 0.05) return null;
  return clip;
}
const place = r => ({x: r2(r.x), y: r2(r.y), w: r2(r.w), h: r2(r.h)});
const FAR = 64; // how far past the page a box may reach before it is cut

// ---------------------------------------------------------------- font names

// Room font names allow letters, digits, spaces and hyphens. Embedded faces
// and text runs use the same spelling, so they still find each other.
export function roomFontName(name) {
  const n = String(name).replace(/[^A-Za-z0-9 -]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 64).trim();
  return /^[A-Za-z0-9-][A-Za-z0-9 -]*$/.test(n) ? n : null;
}
function familyNames(stack) {
  const out = [];
  for (const part of String(stack || "").split(",")) {
    const n = part.trim().replace(/^['"]|['"]$/g, "").trim();
    if (n) out.push(n);
  }
  return out.slice(0, 12);
}
function familyFor(names) {
  for (const n of names) {
    const k = n.toLowerCase();
    if (familyByName.has(k)) return familyByName.get(k);
    if (genericAliases.has(k)) return genericAliases.get(k);
  }
  const first = (names[0] || "").toLowerCase();
  return /mono|code|courier/.test(first) ? "monospace" : /serif|times|georgia|garamond|book|roman/.test(first) && !/sans/.test(first) ? "serif" : "sans-serif";
}
function fontStackFor(names) {
  const out = [];
  for (const n of names) {
    const name = roomFontName(n);
    if (name && !out.includes(name)) out.push(name);
    if (out.length === 6) break;
  }
  return out;
}

// ---------------------------------------------------------------- gradients

function gradientOf(layer, rect, mul, under) {
  if (layer?.type !== "linear" || !Array.isArray(layer.stops)) return null;
  const rad = finite(layer.angle, Math.PI);
  const angle = ((rad * 180 / Math.PI) % 360 + 360) % 360;
  const len = Math.abs(rect.w * Math.sin(rad)) + Math.abs(rect.h * Math.cos(rad)) || 1;
  let stops = layer.stops.slice(0, 16).map(s => {
    const c = packed(s?.color) ?? 0;
    const pos = Number.isFinite(s?.pos) ? s.pos * 100 : Number.isFinite(s?.px) ? (s.px / len) * 100 : null;
    return [pos, inkHex(c, mul)];
  });
  if (stops.length === 1) stops.push([null, stops[0][1]]);
  if (stops.length < 2) return null;
  stops[0][0] ??= 0;
  stops.at(-1)[0] ??= 100;
  let prev = 0;
  for (let i = 1; i < stops.length; i++) {
    if (stops[i][0] === null) continue;
    stops[i][0] = Math.max(stops[i][0], stops[prev][0]);
    for (let j = prev + 1; j < i; j++) stops[j][0] = stops[prev][0] + (stops[i][0] - stops[prev][0]) * (j - prev) / (i - prev);
    prev = i;
  }
  stops = stops.map(([p, c]) => [r2(clamp(p, -200, 300)), c]);
  for (let i = 1; i < stops.length; i++) if (stops[i][0] < stops[i - 1][0]) stops[i][0] = stops[i - 1][0];
  void under;
  return {angle: r2(angle) % 360, stops};
}
// A linear gradient the room can paint, or its average colour: radial and
// conic gradients, and stripes repeating more often than 16 stops can carry.
function gradientPaint(layer, rect, mul, under, node) {
  if (layer.repeating && layer.type === "linear") {
    const expanded = repeatStops(layer, rect);
    if (expanded) {
      const g = gradientOf(expanded, rect, mul, under);
      if (g) return {gradient: g};
    }
    const avg = periodAverage(layer, rect);
    if (avg === null) return {};
    if (node.bg) return {};
    return cA(avg) * mul > 8 ? {bg: hex6(over(avg, under, mul)), ...(cA(avg) * mul < 253 ? {ink: inkHex(avg, mul).padEnd(9, "f")} : {})} : {};
  }
  const g = gradientOf(layer, rect, mul, under);
  if (g) return {gradient: g};
  if (node.bg) return {};
  const avg = averageOf(layer, under, mul);
  return avg === null ? {} : {bg: hex6(avg)};
}
const lineLength = (layer, rect) => {
  const rad = finite(layer.angle, Math.PI);
  return Math.abs(rect.w * Math.sin(rad)) + Math.abs(rect.h * Math.cos(rad)) || 1;
};
function stopPositions(layer, rect) {
  const len = lineLength(layer, rect);
  const stops = layer.stops.map(s => ({c: packed(s?.color) ?? 0, p: Number.isFinite(s?.pos) ? s.pos * len : Number.isFinite(s?.px) ? s.px : null}));
  if (stops.length < 2) return null;
  stops[0].p ??= 0;
  stops.at(-1).p ??= len;
  for (let i = 1; i < stops.length; i++) if (stops[i].p !== null && stops[i].p < stops[i - 1].p) stops[i].p = stops[i - 1].p;
  for (let i = 1; i < stops.length; i++) if (stops[i].p === null) {
    let j = i; while (stops[j].p === null) j++;
    for (let k = i; k < j; k++) stops[k].p = stops[i - 1].p + (stops[j].p - stops[i - 1].p) * (k - i + 1) / (j - i + 1);
  }
  return {stops, len};
}
function repeatStops(layer, rect) {
  const s = stopPositions(layer, rect);
  if (!s) return null;
  const period = s.stops.at(-1).p - s.stops[0].p;
  if (!(period > 0.5)) return null;
  const count = Math.ceil(s.len / period);
  if (count * s.stops.length > 16) return null;
  const stops = [];
  for (let r = 0; r < count; r++) for (const st of s.stops) stops.push({color: st.c, px: st.p + r * period});
  return {...layer, repeating: false, stops};
}
function periodAverage(layer, rect) {
  const s = stopPositions(layer, rect);
  if (!s) return null;
  let total = 0, a = 0, r = 0, g = 0, b = 0;
  for (let i = 0; i + 1 < s.stops.length; i++) {
    const w = s.stops[i + 1].p - s.stops[i].p, x = s.stops[i].c, y = s.stops[i + 1].c;
    if (w <= 0) continue;
    const ax = cA(x) / 255, ay = cA(y) / 255;
    total += w; a += w * (ax + ay) / 2;
    r += w * (cR(x) * ax + cR(y) * ay) / 2; g += w * (cG(x) * ax + cG(y) * ay) / 2; b += w * (cB(x) * ax + cB(y) * ay) / 2;
  }
  if (!(total > 0) || a <= 0) return null;
  const alpha = a / total;
  return ((Math.round(alpha * 255) << 24) | (Math.round(r / a) << 16) | (Math.round(g / a) << 8) | Math.round(b / a)) >>> 0;
}

function averageOf(layer, under, mul) {
  const stops = Array.isArray(layer?.stops) ? layer.stops.filter(s => packed(s?.color) !== null) : [];
  if (!stops.length) return null;
  let r = 0, g = 0, b = 0;
  for (const s of stops) { const c = over(s.color, under, mul); r += cR(c); g += cG(c); b += cB(c); }
  const n = stops.length;
  return ((255 << 24) | (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(b / n)) >>> 0;
}

// ---------------------------------------------------------------- images

function allowedSource(src, ctx) {
  if (typeof src !== "string" || src.length > 4 * 1024 * 1024) return false;
  if (/^data:image\//i.test(src)) return true;
  if (ctx.offline) return false;
  try {
    const u = new URL(src);
    if (u.origin !== ctx.origin) return false;
    if (ctx.lease) return u.pathname.startsWith("/p/" + ctx.lease + "/") ||
      (u.pathname === "/api/asset" && u.searchParams.get("lease") === ctx.lease);
    // The game's own pages: their own files only.
    return !/^\/(?:p|api)\//.test(u.pathname);
  } catch { return false; }
}

function sniff(bytes) {
  const b = bytes;
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return "image/avif";
  const head = new TextDecoder().decode(b.subarray(0, 512)).trimStart();
  if (/^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!doctype svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return "image/svg+xml";
  return null;
}

async function readBody(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const parts = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { void reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out;
}

// Formats the room cannot store directly (GIF, AVIF, SVG, BMP…) are drawn once
// into a PNG at their display size.
async function rasterize(blob, mime, want) {
  let source, width, height, url;
  try {
    if (mime === "image/svg+xml") {
      url = URL.createObjectURL(blob);
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      await img.decode();
      width = img.naturalWidth || want.w; height = img.naturalHeight || want.h;
      source = img;
    } else {
      source = await createImageBitmap(blob);
      width = source.width; height = source.height;
    }
    if (!(width > 0 && height > 0)) return null;
    const scale = mime === "image/svg+xml"
      ? Math.min(1600 / width, 1600 / height, Math.max(1, (2 * Math.max(want.w, 1)) / width, (2 * Math.max(want.h, 1)) / height))
      : Math.min(1, 2048 / width, 2048 / height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
    const png = await new Promise(r => canvas.toBlob(r, "image/png"));
    if (!png) return null;
    return {bytes: new Uint8Array(await png.arrayBuffer()), mime: "image/png"};
  } catch {
    return null;
  } finally {
    if (url) URL.revokeObjectURL(url);
    source?.close?.();
  }
}

const VIDEO_BYTES = 16 * 1024 * 1024;

/** One frame from a third of the way in (at most 4s), drawn at about its display size. */
async function videoFrame(blob, want, signal) {
  if (typeof document === "undefined") return null;
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  try {
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const wait = (event, ms) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("video timeout")), ms);
      const stop = () => { clearTimeout(timer); signal?.removeEventListener("abort", stop); };
      video.addEventListener(event, () => { stop(); resolve(); }, {once: true});
      video.addEventListener("error", () => { stop(); reject(Error("video error")); }, {once: true});
      signal?.addEventListener("abort", () => { stop(); reject(Error("aborted")); }, {once: true});
    });
    const loaded = wait("loadeddata", 8000);
    video.src = url;
    await loaded;
    const at = Number.isFinite(video.duration) && video.duration > 0 ? Math.min(video.duration / 3, 4) : 0;
    if (at > 0.05) { const seeked = wait("seeked", 6000); video.currentTime = at; await seeked; }
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!(vw > 0 && vh > 0)) return null;
    const scale = Math.min(1, 1600 / vw, 1600 / vh, Math.max(want?.w || vw, 64) * 2 / vw);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(vw * scale));
    canvas.height = Math.max(1, Math.round(vh * scale));
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    const png = await new Promise(r => canvas.toBlob(r, "image/png"));
    return png ? {bytes: new Uint8Array(await png.arrayBuffer()), mime: "image/png"} : null;
  } catch {
    return null;
  } finally {
    video.removeAttribute("src");
    try { video.load(); } catch {}
    URL.revokeObjectURL(url);
  }
}

async function loadImage(src, want, signal) {
  let bytes, mime;
  const embedded = /^data:image\/(?:png|jpeg|webp);base64,/i.test(src) && embeddedRaster(src);
  if (embedded) ({bytes, mime} = embedded);
  else if (/^data:/i.test(src)) {
    try {
      const blob = await (await fetch(src)).blob();
      if (blob.size > pageImageBytes) return null;
      bytes = new Uint8Array(await blob.arrayBuffer());
      mime = sniff(bytes) || blob.type;
    } catch { return null; }
  } else {
    let response;
    try { response = await fetch(src, {credentials: "omit", referrerPolicy: "no-referrer", signal}); }
    catch { return null; }
    if (!response.ok) { void response.body?.cancel().catch(() => {}); return null; }
    const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    // A video with no poster: its picture is one frame from it.
    if (type.startsWith("video/")) {
      const clip = await readBody(response, VIDEO_BYTES).catch(() => null);
      const drawn = clip?.length ? await videoFrame(new Blob([clip], {type}), want, signal) : null;
      if (!drawn) return null;
      ({bytes, mime} = drawn);
      const asset = await encodePageRaster(bytes, mime);
      return asset?.data ? {data: asset.data, width: asset.width, height: asset.height, original: {source: {bytes, mime}, width: asset.width, height: asset.height}} : null;
    }
    bytes = await readBody(response, pageImageBytes).catch(() => null);
    if (!bytes?.length) return null;
    mime = sniff(bytes) || (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) {
    if (!/^image\//.test(mime || "")) return null;
    const drawn = await rasterize(new Blob([bytes], {type: mime}), mime, want);
    if (!drawn) return null;
    ({bytes, mime} = drawn);
  }
  const asset = await encodePageRaster(bytes, mime);
  if (!asset?.data) return null;
  return {data: asset.data, width: asset.width, height: asset.height, original: {source: {bytes, mime}, width: asset.width, height: asset.height}};
}

async function loadImages(requests, signal, onProgress) {
  const results = new Map();
  const queue = [...requests];
  const deadline = Date.now() + 25000;
  let done = 0;
  async function worker() {
    while (queue.length && !signal?.aborted && Date.now() < deadline) {
      const [src, want] = queue.shift();
      const asset = await loadImage(src, want, signal).catch(() => null);
      if (asset) results.set(src, asset);
      onProgress?.(++done / requests.length);
    }
  }
  await Promise.all(Array.from({length: 6}, worker));
  return results;
}

// ---------------------------------------------------------------- fonts

function parseFace(css) {
  if (typeof css !== "string" || css.length > 20000) return null;
  const prop = name => {
    const m = new RegExp("(?:^|[;{\\s])" + name + "\\s*:\\s*([^;}]+)", "i").exec(css);
    return m ? m[1].trim() : "";
  };
  const family = familyNames(prop("font-family"))[0];
  if (!family) return null;
  const weights = prop("font-weight").split(/\s+/).map(w => (w === "bold" ? 700 : w === "normal" || !w ? 400 : Math.round(parseFloat(w))));
  const weight = clamp(Number.isFinite(weights[0]) ? weights[0] : 400, 1, 1000);
  const weightMax = Number.isFinite(weights[1]) ? clamp(weights[1], weight, 1000) : undefined;
  const style = /italic|oblique/i.test(prop("font-style")) ? "italic" : "normal";
  const range = prop("unicode-range");
  const srcs = [];
  for (const m of prop("src").matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)(?:\s*format\(\s*['"]?([\w-]+)['"]?\s*\))?/gi)) srcs.push({url: m[2], format: (m[3] || "").toLowerCase()});
  const rank = s => (s.format.startsWith("woff2") || /\.woff2(?:$|\?)/i.test(s.url) ? 0 : s.format.startsWith("woff") || /\.woff(?:$|\?)/i.test(s.url) ? 1 : s.format.startsWith("truetype") || /\.ttf(?:$|\?)/i.test(s.url) ? 2 : 3);
  srcs.sort((a, b) => rank(a) - rank(b));
  const ranges = [];
  for (const item of range.split(",")) {
    const m = /^\s*U\+([0-9A-F?]{1,6})(?:-([0-9A-F]{1,6}))?\s*$/i.exec(item);
    if (!m) continue;
    const start = parseInt(m[1].replace(/\?/g, "0"), 16), end = parseInt(m[2] || m[1].replace(/\?/g, "F"), 16);
    ranges.push([start, end]);
  }
  return {family, weight, weightMax, style, unicodeRange: range || undefined, ranges, srcs: srcs.filter(s => rank(s) < 3)};
}

function fontMime(bytes) {
  const sig = (bytes[0] << 24 | bytes[1] << 16 | bytes[2] << 8 | bytes[3]) >>> 0;
  if (sig === 0x774f4632) return "font/woff2";
  if (sig === 0x774f4646) return "font/woff";
  if (sig === 0x00010000) return "font/ttf";
  return null;
}

async function embedFonts(serial, usage, ctx, signal) {
  const faces = (Array.isArray(serial.fontFaces) ? serial.fontFaces.slice(0, 300) : []).map(parseFace).filter(Boolean);
  if (!faces.length || !usage.size) return [];
  const scored = [];
  for (const face of faces) {
    const key = face.family.toLowerCase();
    let score = 0;
    for (const [k, u] of usage) {
      if (u.family !== key || u.italic !== (face.style === "italic")) continue;
      const lo = face.weight, hi = face.weightMax ?? face.weight;
      if (u.weight < lo - 150 || u.weight > hi + 150) continue;
      let covered = 0;
      for (const [cp, n] of u.chars) if (!face.ranges.length || face.ranges.some(([a, b]) => cp >= a && cp <= b)) covered += n;
      score += covered * (u.weight >= lo && u.weight <= hi ? 1 : 0.4);
      void k;
    }
    if (score > 0) scored.push({face, score});
  }
  scored.sort((a, b) => b.score - a.score);
  const chosen = [];
  let chars = 0;
  for (const {face} of scored) {
    if (chosen.length >= fontFileLimits.faces || signal?.aborted) break;
    const name = roomFontName(face.family);
    if (!name) continue;
    for (const src of face.srcs) {
      let url;
      try { url = new URL(src.url, serial.url).href; } catch { continue; }
      if (!/^data:/i.test(url) && !allowedSource(url, ctx)) continue;
      let bytes;
      try {
        const res = await fetch(url, {credentials: "omit", referrerPolicy: "no-referrer", signal});
        if (!res.ok) { void res.body?.cancel().catch(() => {}); continue; }
        bytes = await readBody(res, fontFileLimits.bytes);
      } catch { continue; }
      const mime = bytes && fontMime(bytes);
      if (!mime || !validFontBytes(bytes, mime)) continue;
      let binary = "";
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      const data = "data:" + mime + ";base64," + btoa(binary);
      if (chars + data.length > fontFileLimits.dataChars) break;
      const record = {family: name, weight: face.weight, ...(face.weightMax > face.weight ? {weightMax: face.weightMax} : {}), style: face.style,
        ...(face.unicodeRange ? {unicodeRange: face.unicodeRange} : {}), data};
      if (!validFontDescriptor(record)) { delete record.unicodeRange; if (!validFontDescriptor(record)) break; }
      try { await new FontFace("PlayfieldProbe", bytes).load(); } catch { break; }
      chosen.push(record);
      chars += data.length;
      break;
    }
  }
  return fontListFits(chosen) ? chosen : [];
}

// ---------------------------------------------------------------- the conversion

function runsFrom(serial, H) {
  const glyphs = Array.isArray(serial.glyphs) ? serial.glyphs.slice(0, 60000) : [];
  const styles = Array.isArray(serial.styles) ? serial.styles : [];
  const runs = [];
  let cur = null;
  const flush = () => { if (cur && cur.items.length) runs.push(cur); cur = null; };
  for (const g of glyphs) {
    const box = rectOf(g);
    const style = styles[g?.s];
    if (!box || !style || typeof g.ch !== "string" || !g.ch || g.ch.length > 16 || box.w <= 0 || box.h <= 0 || box.y >= H) continue;
    const prev = cur?.items.at(-1);
    const sameLine = prev && Math.abs(box.y + box.h / 2 - (prev.y + prev.h / 2)) < Math.max(2, Math.min(box.h, prev.h) * 0.5);
    const forward = style.rtl || box.x >= prev?.x - 0.5;
    if (!cur || cur.t !== g.t || cur.s !== g.s || !sameLine || !forward || cur.len >= 300 ||
        Math.abs(box.x - (prev.x + prev.w)) > Math.max(48, finite(style.size, 16) * 6) && !style.rtl) {
      flush();
      cur = {t: g.t, s: g.s, style, color: packed(g.color) ?? 0xff000000, z: finite(g.z), n: finite(g.n), items: [], len: 0, base: finite(g.base, box.y + box.h * 0.8)};
    }
    cur.items.push({ch: g.ch, sp: g.sp === true && cur.items.length > 0, ...box});
    cur.len += g.ch.length + (g.sp && cur.items.length > 1 ? 1 : 0);
  }
  flush();
  return runs;
}

function textNode(run) {
  const items = run.items;
  const x = Math.min(...items.map(i => i.x)), right = Math.max(...items.map(i => i.x + i.w));
  const y = Math.min(...items.map(i => i.y)), bottom = Math.max(...items.map(i => i.y + i.h));
  const w = right - x, h = bottom - y;
  if (!(w > 0 && h > 0)) return null;
  let text = "";
  const glyphs = [];
  const rtl = run.style.rtl === true;
  for (let i = 0; i < items.length; i++) {
    const g = items[i];
    if (g.sp) {
      const p = items[i - 1];
      const a = rtl ? p.x : p.x + p.w, b = rtl ? g.x + g.w : g.x;
      text += " ";
      glyphs.push(text.length, r2(clamp(Math.min(a, b) - x, 0, w)), r2(clamp(Math.max(a, b) - x, 0, w)));
    }
    text += g.ch;
    const left = r2(clamp(g.x - x, 0, w));
    glyphs.push(text.length, left, r2(clamp(g.x + g.w - x, left, w)));
  }
  if (text.length > 320) return null;
  const s = run.style;
  const names = familyNames(s.family);
  const node = {kind: "text", tag: tagOf(s.tag, "span"), x: r2(x), y: r2(y), w: r2(w), h: r2(h), text,
    color: inkHex(run.color), size: r2(clamp(finite(s.size, 16), 1, 256)), family: familyFor(names),
    weight: Math.round(clamp(finite(s.weight, 400), 1, 1000)), glyphs};
  // Glyph offsets are relative to the run; keep the last glyph within the run width.
  for (let i = 1; i < glyphs.length; i += 3) { glyphs[i] = Math.min(glyphs[i], node.w); glyphs[i + 1] = Math.min(Math.max(glyphs[i + 1], glyphs[i]), node.w); }
  if (s.italic) node.italic = true;
  if (s.underline) node.underline = true;
  const spacing = Math.round(clamp(finite(s.spacing), -32, 64) * 1000) / 1000;
  if (spacing) node.spacing = spacing;
  const baseline = r2(run.base - y);
  if (baseline >= 0 && baseline <= node.h) node.baseline = baseline;
  if (rtl) node.dir = "rtl";
  const stack = fontStackFor(names);
  if (stack.length) node.fontStack = stack;
  const shadow = typeof s.shadow === "string" && /^(rgba?\([^)]*\)|#[0-9a-f]{3,8})\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/i.exec(s.shadow);
  if (shadow) {
    const c = parseCssColor(shadow[1]);
    if (c !== null) node.shadow = [r2(clamp(+shadow[2], -64, 64)), r2(clamp(+shadow[3], -64, 64)), r2(clamp(+shadow[4], 0, 64)), inkHex(c)];
  }
  return node;
}

function parseCssColor(s) {
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i.exec(s);
  if (!m) return null;
  const a = m[4] === undefined ? 1 : parseFloat(m[4]) / (m[5] ? 100 : 1);
  return ((Math.round(clamp(a, 0, 1) * 255) << 24) | (clamp(+m[1], 0, 255) << 16) | (clamp(+m[2], 0, 255) << 8) | clamp(+m[3], 0, 255)) >>> 0;
}

/**
 * serial: the extractor's output. ctx: {source, origin, lease, offline, local, viewportWidth, signal, onProgress}.
 * Returns {map, partial}.
 */
export async function serialToMap(serial, ctx) {
  const signal = ctx.signal;
  const W = clamp(Math.round(finite(serial?.width, 1100)), 320, 4096);
  const H = clamp(Math.ceil(finite(serial?.height, 580)), 360, 8000);
  const base = packed(serial?.base) !== null ? over(serial.base, 0xffffffff) : 0xffffffff;
  const page = {x: 0, y: 0, w: W, h: H};
  const items = []; // {node, z, n, contact?, image?: {src, kind, ...}}
  const features = [];
  const addFeature = (kind, rect, title, color, background) => {
    const id = "f" + features.length;
    features.push({id, kind, ...place(rect), title: clean(title, 72), color: hex6(color), background: hex6(background),
      borderColor: hex6(over(SHADE, background))});
    return id;
  };

  const paints = Array.isArray(serial?.paints) ? serial.paints.slice(0, 40000) : [];
  const wants = new Map(); // src -> {w, h, area, content}
  const want = (src, w, h, content) => {
    const prev = wants.get(src) || {w: 0, h: 0, area: 0, content: false};
    wants.set(src, {w: Math.max(prev.w, w), h: Math.max(prev.h, h), area: prev.area + w * h, content: prev.content || content});
  };
  for (const p of paints) {
    const rect = rectOf(p);
    if (!rect || empty(rect)) continue;
    const clipRect = p.clip ? rectOf(p.clip) : null;
    const bounds = intersect(clipRect, page);
    const z = finite(p.z), n = finite(p.n);
    const opacity = clamp(finite(p.opacity, 1), 0, 1);
    const under = packed(p.under) !== null ? over(p.under, 0xffffffff) : base;
    if (p.k === "box") {
      const visible = intersect(rect, bounds);
      if (empty(visible)) continue;
      // A box reaching far past the page (a whole-document background) is cut
      // to the page; the room would refuse its full size, and its cut edges are never seen.
      const cut = {t: rect.y < -FAR, r: rect.x + rect.w > W + FAR, b: rect.y + rect.h > H + FAR, l: rect.x < -FAR};
      const br = cut.t || cut.r || cut.b || cut.l ? intersect(rect, {x: -FAR, y: -FAR, w: W + 2 * FAR, h: H + 2 * FAR}) : rect;
      const node = {kind: "box", tag: tagOf(p.tag), ...place(br)};
      const clip = insets(node, visible);
      if (clip === null) continue;
      if (clip) node.clip = clip;
      const bg = packed(p.bg);
      if (bg !== null && cA(bg) * opacity > 8) {
        node.bg = hex6(over(bg, under, opacity));
        if (cA(bg) * opacity < 253) node.ink = inkHex(bg, opacity).padEnd(9, "f");
      }
      const layers = Array.isArray(p.layers) ? p.layers.slice(0, 8) : [];
      // The room paints one gradient per box: the topmost one below any picture.
      const firstImage = layers.findIndex(l => l?.kind === "img");
      const below = firstImage < 0 ? layers : layers.slice(0, firstImage);
      const grad = [...below].reverse().find(l => l?.kind === "grad");
      if (grad) Object.assign(node, gradientPaint(grad, br, opacity, under, node));
      const b = p.border;
      if (b && Array.isArray(b.w) && Array.isArray(b.c)) {
        const edges = [0, 1, 2, 3].map(i => {
          if ([cut.t, cut.r, cut.b, cut.l][i]) return null;
          const w = finite(b.w[i]), c = packed(b.c[i]);
          if (w < 0.5 || c === null || cA(c) * opacity < 10) return null;
          const edge = [r2(clamp(w, 0, 24)), hex6(over(c, under, opacity))];
          if (cA(c) * opacity < 253) edge.push(inkHex(c, opacity).padEnd(9, "f"));
          return edge;
        });
        if (edges.some(Boolean)) node.border = edges;
      }
      if (Array.isArray(p.shadows) && p.shadows.length) {
        const shadows = p.shadows.slice(0, 4).map(s => [r2(clamp(finite(s.x), -256, 256)), r2(clamp(finite(s.y), -256, 256)),
          r2(clamp(finite(s.blur), 0, 256)), r2(clamp(finite(s.spread), -128, 128)), inkHex(packed(s.color) ?? 0xff000000, opacity), false]);
        node.shadows = shadows;
      }
      const radius = Array.isArray(p.radius) ? finite(p.radius[0]) : 0;
      if (radius > 0.25 && br === rect) node.radius = r2(clamp(radius, 0, 256));
      if (p.control === "button" || p.control === "field") node.control = p.control;
      if (node.bg || node.gradient || node.border || node.shadows) items.push({node, z, n});
      // Background pictures, bottom-most first, are placed once their size is
      // known. A gradient above a picture gets a box of its own above it.
      let k = 0;
      for (const layer of firstImage < 0 ? [] : layers.slice(firstImage)) {
        if (layer?.kind === "grad") {
          const topBox = {kind: "box", tag: node.tag, ...place(br), ...(node.clip ? {clip: node.clip} : {}), ...(node.radius ? {radius: node.radius} : {})};
          Object.assign(topBox, gradientPaint(layer, br, opacity, under, topBox));
          if (topBox.gradient || topBox.bg) items.push({node: topBox, z, n: n + 0.001 * ++k});
          continue;
        }
        if (layer?.kind !== "img" || typeof layer.url !== "string" || !allowedSource(layer.url, ctx)) continue;
        want(layer.url, rect.w, rect.h, false);
        items.push({z, n: n + 0.001 * ++k, background: {src: layer.url, layer, rect, visible, tag: tagOf(p.tag)}});
      }
    } else if (p.k === "image") {
      const cb = rect, visible = intersect(cb, bounds);
      if (empty(visible) || !allowedSource(p.src, ctx)) continue;
      const dest = rectOf({x: p.dx, y: p.dy, w: p.dw, h: p.dh}) || cb;
      const content = p.feature === true && p.tag === "img";
      want(p.src, Math.max(cb.w, dest.w), Math.max(cb.h, dest.h), content);
      items.push({z, n, picture: {src: p.src, cb, dest, visible, fit: typeof p.fit === "string" ? p.fit : "fill", tag: p.tag === "img" ? "img" : "div",
        alt: clean(p.alt, 100), radius: Array.isArray(p.radius) ? p.radius.map(v => finite(v)) : null, poster: p.poster === true,
        content, under, nw: finite(p.nw), nh: finite(p.nh)}});
    }
  }

  // Text runs, painted with the element that owns them.
  const usage = new Map();
  for (const run of runsFrom(serial, H)) {
    const node = textNode(run);
    if (!node) continue;
    const s = run.style;
    const under = packed(s.under) !== null ? over(s.under, 0xffffffff) : base;
    const item = {node, z: run.z, n: run.n};
    if (s.heading && node.text.trim()) item.contact = addFeature("heading", node, node.text, over(run.color, under), under);
    items.push(item);
    // Which web fonts carry this page's text?
    const key = (familyNames(s.family)[0] || "").toLowerCase();
    if (key) {
      const u = usage.get(key + "|" + s.weight + "|" + s.italic) || {family: key, weight: finite(s.weight, 400), italic: !!s.italic, chars: new Map()};
      for (const ch of node.text) { const cp = ch.codePointAt(0); u.chars.set(cp, (u.chars.get(cp) || 0) + 1); }
      usage.set(key + "|" + s.weight + "|" + s.italic, u);
    }
  }
  // Other families in each stack can supply glyphs too (icon fonts, fallbacks).
  for (const st of Array.isArray(serial?.styles) ? serial.styles : []) {
    for (const name of familyNames(st?.family).slice(1, 4)) {
      const key = name.toLowerCase() + "|" + st.weight + "|" + st.italic;
      if (!usage.has(key)) usage.set(key, {family: name.toLowerCase(), weight: finite(st.weight, 400), italic: !!st.italic, chars: new Map([[0x41, 1]])});
    }
  }

  ctx.onProgress?.(0.1);
  // Content pictures first, then the largest decorations, up to the room's limit.
  const order = [...wants].sort((a, b) => (b[1].content - a[1].content) || b[1].area - a[1].area).slice(0, fullPageLimits.maxImages * 2);
  const [loaded, fonts] = await Promise.all([
    loadImages(order.map(([src, w]) => [src, w]), signal, f => ctx.onProgress?.(0.1 + f * 0.7)),
    embedFonts(serial, usage, ctx, signal).catch(() => []),
  ]);
  signal?.throwIfAborted();

  const images = [], originals = new Map(), indexOf = new Map(), byData = new Map();
  const imageIndex = src => {
    if (indexOf.has(src)) return indexOf.get(src);
    const asset = loaded.get(src);
    if (!asset) { indexOf.set(src, -1); return -1; }
    let i = byData.get(asset.data);
    if (i === undefined) {
      if (images.length >= fullPageLimits.maxImages) { indexOf.set(src, -1); return -1; }
      i = images.push(asset.data) - 1;
      byData.set(asset.data, i);
      originals.set(i, asset.original);
    }
    indexOf.set(src, i);
    return i;
  };

  const out = [];
  for (const item of items) {
    if (item.node) { out.push(item); continue; }
    if (item.picture) {
      const pic = item.picture, i = imageIndex(pic.src);
      if (i < 0) {
        // A missing content picture keeps its place, like a broken image.
        if (pic.content) {
          const node = {kind: "box", tag: "img", ...place(pic.cb), bg: "#d6d9e2", ...(pic.alt ? {alt: pic.alt} : {})};
          const clip = insets(node, pic.visible);
          if (clip === null) continue;
          if (clip) node.clip = clip;
          out.push({node, z: item.z, n: item.n, contact: addFeature("image", pic.visible, pic.alt || "Image", 0xff202124, pic.under)});
        }
        continue;
      }
      const asset = loaded.get(pic.src);
      const same = (a, b) => Math.abs(a.x - b.x) < 0.75 && Math.abs(a.y - b.y) < 0.75 && Math.abs(a.w - b.w) < 0.75 && Math.abs(a.h - b.h) < 0.75;
      let node;
      if (same(pic.dest, pic.cb) || (["cover", "contain"].includes(pic.fit) && !pic.poster) || pic.poster) {
        const fit = same(pic.dest, pic.cb) && !pic.poster ? "fill" : ["cover", "contain"].includes(pic.fit) ? pic.fit : "contain";
        const fx = pic.cb.w - pic.dest.w, fy = pic.cb.h - pic.dest.h;
        const px = Math.abs(fx) < 0.5 ? 50 : clamp((pic.dest.x - pic.cb.x) / fx * 100, 0, 100);
        const py = Math.abs(fy) < 0.5 ? 50 : clamp((pic.dest.y - pic.cb.y) / fy * 100, 0, 100);
        node = {kind: "image", tag: pic.tag, ...place(pic.cb), image: i, fit, position: r2(px) + "% " + r2(py) + "%", alt: pic.alt};
        if (pic.radius?.some(v => v > 0.25)) {
          const [tl, tr, br, bl] = pic.radius;
          node.corners = [tl, tl, tr, tr, br, br, bl, bl].map((v, k) => r2(clamp(v, 0, k % 2 ? node.h : node.w)));
        }
      } else {
        // object-fit: none / scale-down / explicit sizes: the picture at its drawn size, cut to its box.
        node = {kind: "image", tag: pic.tag, ...place(pic.dest), image: i, fit: "fill", position: "50% 50%", alt: pic.alt};
      }
      const clip = insets(node, pic.visible);
      if (clip === null) continue;
      if (clip) node.clip = clip;
      const contact = pic.content && pic.tag === "img" ? addFeature("image", pic.visible, pic.alt || "Image", 0xff202124, pic.under) : undefined;
      out.push({node, z: item.z, n: item.n, contact});
      void asset;
      continue;
    }
    if (item.background) {
      const bgItem = item.background, i = imageIndex(bgItem.src);
      if (i < 0) continue;
      const asset = loaded.get(bgItem.src);
      for (const node of backgroundNodes(bgItem, asset, i)) out.push({node, z: item.z, n: item.n});
    }
  }
  out.sort((a, b) => a.z - b.z || a.n - b.n);
  let truncated = false;
  if (out.length > fullPageLimits.maxNodes) { out.length = fullPageLimits.maxNodes; truncated = true; }
  // As in Destroy Any Website, text is drawn on its own layer above every box
  // and picture: a panel's background can never cover its own labels, even
  // when the page's stacking order is read imperfectly.
  out.sort((a, b) => (a.node.kind === "text") - (b.node.kind === "text"));

  const nodes = out.map(o => o.node), contacts = out.map(o => o.contact);
  const used = new Set(contacts.filter(Boolean));
  const pageHeight = Math.max(580, Math.ceil(H));
  const contentWidth = Math.round(clamp(finite(serial.contentWidth, W), 1, W));
  const layout = normalizePageLayout({
    pageWidth: W, pageHeight, features: features.filter(f => used.has(f.id)),
    capture(featureTiles, sceneImages) {
      nodes.forEach((node, i) => { const id = contacts[i] && featureTiles.get(contacts[i]); if (id) node.tileId = id; });
      return {version: 2, width: W, contentWidth: Math.min(contentWidth, W), height: pageHeight, scale: 1, offsetX: 0, offsetY: 0,
        background: hex6(base), images: sceneImages, nodes};
    },
  });
  const {tiles: surfaces, featureTiles} = layoutDocumentPlatforms(layout.features, layout, {maxTiles: fullPageLimits.maxNodes});
  let scene = layout.capture(featureTiles, images);
  if (scene.contentWidth !== undefined && !(Number.isInteger(scene.contentWidth) && scene.contentWidth >= 1 && scene.contentWidth <= 1100)) delete scene.contentWidth;
  let photos = originals;
  if (ctx.local) {
    photos = new Map();
    scene = localScene(scene, (before, after) => { if (originals.has(before)) photos.set(after, originals.get(before)); });
  }
  if (fonts.length) scene.fonts = fonts;
  const tiles = surfaces.map(({featureId, ...tile}) => tile);
  const title = ctx.title || clean(serial.title, 80) || (() => { try { return clean(new URL(ctx.source).hostname, 80); } catch { return "Web page"; } })();
  const map = await finishDocumentMap(ctx.source, title, tiles, scene, fullPageLimits,
    {originals: photos, viewportWidth: ctx.viewportWidth || W, signal});
  return {map, partial: truncated || finite(serial.docHeight) > H + 1};
}

// background-size / -position / -repeat -> picture nodes cut to the element's box
function backgroundNodes(item, asset, index) {
  const {layer, rect, visible} = item;
  const nw = asset.width || rect.w, nh = asset.height || rect.h;
  let dw = nw, dh = nh;
  const size = typeof layer.size === "string" ? layer.size : "auto";
  if (size === "cover" || size === "contain") {
    const s = size === "cover" ? Math.max(rect.w / nw, rect.h / nh) : Math.min(rect.w / nw, rect.h / nh);
    dw = nw * s; dh = nh * s;
  } else {
    const [a, b] = size.split(/\s+/);
    const len = (t, total) => (!t || t === "auto" ? NaN : t.endsWith("%") ? (parseFloat(t) / 100) * total : parseFloat(t));
    const w = len(a, rect.w), h = len(b, rect.h);
    if (!isNaN(w) && !isNaN(h)) { dw = w; dh = h; }
    else if (!isNaN(w)) { dw = w; dh = (nh * w) / nw; }
    else if (!isNaN(h)) { dh = h; dw = (nw * h) / nh; }
  }
  if (!(dw >= 1 && dh >= 1)) return [];
  const pos = Array.isArray(layer.pos) ? layer.pos : [];
  const off = (t, free) => (!t ? 0 : String(t).endsWith("%") ? (parseFloat(t) / 100) * free : parseFloat(t) || 0);
  const x0 = rect.x + off(pos[0], rect.w - dw), y0 = rect.y + off(pos[1], rect.h - dh);
  const rep = typeof layer.rep === "string" ? layer.rep : "repeat";
  const rx = rep === "repeat" || rep === "repeat-x" || rep.startsWith("repeat ") || rep === "space" || rep === "round";
  const ry = rep === "repeat" || rep === "repeat-y" || rep.endsWith(" repeat") || rep === "space" || rep === "round";
  // Only the tiles that show: a pattern down a whole long document is cut to the page.
  const along = (start, size, repeat, from, to) => {
    if (!repeat) return [start];
    const out = [];
    for (let k = Math.floor((from - start) / size); start + k * size < to && out.length <= 24; k++) out.push(start + k * size);
    return out;
  };
  const xs = along(x0, dw, rx, Math.max(rect.x, visible.x), Math.min(rect.x + rect.w, visible.x + visible.w));
  const ys = along(y0, dh, ry, Math.max(rect.y, visible.y), Math.min(rect.y + rect.h, visible.y + visible.h));
  // A fine repeating pattern would need too many pictures: leave it out.
  if (xs.length * ys.length > 24) return [];
  const out = [];
  for (const y of ys) for (const x of xs) {
    const node = {kind: "image", tag: item.tag, x: r2(x), y: r2(y), w: r2(dw), h: r2(dh), background: true, image: index, fit: "fill", position: "50% 50%", alt: ""};
    const cut = intersect(node, visible);
    if (empty(cut)) continue;
    const clip = insets(node, cut);
    if (clip === null) continue;
    if (clip) node.clip = clip;
    out.push(node);
  }
  return out;
}
