// Page -> level extractor, shared by the game page and the agent injected into
// proxied pages. It copies a live page glyph by glyph: every grapheme's box is
// read from a DOM Range, and every painted box, border, shadow, gradient and
// image is recorded in paint order.
//
// Runs in two places:
//  1. In the game page (static mode, local files, the game's own editions):
//     extract(frameDocument, frameWindow, opts, progress)
//  2. Injected into proxied pages (scripts mode): talks to the game with
//     daw:alive -> daw:extract -> (daw:width <-> daw:resized) -> daw:progress* -> daw:level | daw:error
//
// Output ("serial level"):
//  { url, title, width, height, docHeight, contentWidth, base, paints[], glyphs[], styles[], blocks[], fontFaces[], fonts[] }
//  paints: box  {k:"box", tag, x,y,w,h, radius[4], bg, layers[], border, shadows[], opacity, clip, under, control?, z, n}
//          image{k:"image", tag, x,y,w,h (clip box), src, dx,dy,dw,dh (dest), radius, opacity, clip, feature?, alt?, z, n}
//  glyphs: {ch, x,y,w,h, base, font, size, color, underline, s (style), t (text node), sp (space before), z, n}
//  colors are packed 0xAARRGGBB (unsigned)

const SKIP = new Set(["script", "style", "head", "meta", "link", "title", "template", "noscript", "br", "wbr", "option", "optgroup", "datalist", "map", "area", "track", "source", "param", "dialog"]);
const REPLACED = new Set(["img", "svg", "video", "canvas", "iframe", "embed", "object"]);
const CONTROLS = new Set(["input", "textarea", "select", "button"]);
const META_NAME = "destroy-any-website";

// ------------------------------------------------------------ colors
const rgba = (r, g, b, a = 255) => (((a & 255) << 24) | ((r & 255) << 16) | ((g & 255) << 8) | (b & 255)) >>> 0;
const cA = (c) => c >>> 24, cR = (c) => (c >>> 16) & 255, cG = (c) => (c >>> 8) & 255, cB = (c) => c & 255;
const WHITE = rgba(255, 255, 255);

const colorCache = new Map();
let probe = null;
function parseColor(s) {
  if (!s) return null;
  s = s.trim();
  if (s === "transparent" || s === "none") return null;
  const m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i);
  if (m) {
    const a = m[4] === undefined ? 1 : parseFloat(m[4]) / (m[5] ? 100 : 1);
    if (a * 255 < 3) return null;
    return rgba(Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3]), Math.round(Math.min(1, a) * 255));
  }
  if (colorCache.has(s)) return colorCache.get(s);
  if (!probe) {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    probe = c.getContext("2d", { willReadFrequently: true });
  }
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = "rgba(0,0,0,0)";
  probe.fillStyle = s; // oklch(), lab(), color(), named… all handled by the canvas parser
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  const v = d[3] < 3 ? null : rgba(d[0], d[1], d[2], d[3]);
  colorCache.set(s, v);
  return v;
}
/** composite `top` (with extra alpha mul) over opaque `under` */
function over(top, under, mul = 1) {
  const a = (cA(top) / 255) * mul;
  return rgba(
    Math.round(cR(under) * (1 - a) + cR(top) * a),
    Math.round(cG(under) * (1 - a) + cG(top) * a),
    Math.round(cB(under) * (1 - a) + cB(top) * a),
    255
  );
}
function dist(a, b) {
  const r = cR(a) - cR(b), g = cG(a) - cG(b), bl = cB(a) - cB(b);
  return Math.sqrt(r * r + g * g + bl * bl);
}

// ------------------------------------------------------------ CSS value parsing
/** split on a separator at paren depth 0 */
function splitTop(s, sep = ",") {
  const out = [];
  let depth = 0, cur = "", q = null;
  for (const ch of s) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (depth === 0 && (sep === " " ? /\s/.test(ch) : ch === sep)) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const COLOR_RE = /((?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)|#[0-9a-f]{3,8}\b|\btransparent\b)/i;

function parseAngle(tok) {
  const m = tok.match(/(-?[\d.]+)(deg|rad|turn|grad)/i);
  if (!m) return null;
  const v = parseFloat(m[1]), u = m[2].toLowerCase();
  return u === "deg" ? (v * Math.PI) / 180 : u === "rad" ? v : u === "turn" ? v * 2 * Math.PI : (v * Math.PI) / 200;
}

function parseGradient(layer) {
  const m = layer.match(/^(repeating-)?(linear|radial|conic)-gradient\((.*)\)$/is);
  if (!m) return null;
  const type = m[2].toLowerCase();
  const args = splitTop(m[3]);
  const g = { kind: "grad", type, repeating: !!m[1], angle: Math.PI, shape: "ellipse", size: "farthest-corner", at: ["50%", "50%"], from: 0, stops: [] };
  let first = 0;
  const a0 = args[0] || "";
  const a0NoColor = a0.replace(/\bin\s+[\w-]+(\s+(shorter|longer|increasing|decreasing)\s+hue)?/i, "").trim();
  if (!COLOR_RE.test(a0) || /^(to\s|circle|ellipse|closest|farthest|at\s|from\s|in\s|-?[\d.]+(deg|rad|turn|grad)\b)/i.test(a0NoColor || a0)) {
    first = 1;
    if (type === "linear") {
      const ang = parseAngle(a0);
      if (ang !== null) g.angle = ang;
      else if (/\bto\s/i.test(a0)) {
        const s = a0.toLowerCase();
        const x = s.includes("right") ? 1 : s.includes("left") ? -1 : 0;
        const y = s.includes("bottom") ? 1 : s.includes("top") ? -1 : 0;
        g.angle = Math.atan2(x, -y); // CSS: 0 = up, clockwise
        g.corner = x !== 0 && y !== 0 ? [x, y] : null;
      }
    } else {
      const atM = a0.match(/\bat\s+(.+)$/i);
      if (atM) {
        const p = atM[1].trim().split(/\s+/);
        g.at = [p[0] || "50%", p[1] || p[0] || "50%"].map(keywordPos);
      }
      if (type === "radial") {
        if (/\bcircle\b/i.test(a0)) g.shape = "circle";
        const sz = a0.match(/(closest-side|closest-corner|farthest-side|farthest-corner)/i);
        if (sz) g.size = sz[1].toLowerCase();
        const len = a0.replace(/\bat\s+.+$/i, "").match(/(-?[\d.]+)(px|%)(?:\s+(-?[\d.]+)(px|%))?/);
        if (len) g.explicit = [len[1] + len[2], len[3] ? len[3] + len[4] : null];
      } else {
        const fromM = a0.match(/from\s+(-?[\d.]+(?:deg|rad|turn|grad))/i);
        if (fromM) g.from = parseAngle(fromM[1]) || 0;
      }
    }
  }
  for (let i = first; i < args.length; i++) {
    const cm = args[i].match(COLOR_RE);
    if (!cm) continue; // interpolation hints are ignored
    const col = parseColor(cm[1]);
    const rest = args[i].replace(cm[1], " ").trim().split(/\s+/).filter(Boolean);
    const toStop = (t) => {
      if (!t) return { pos: null, px: null };
      if (t.endsWith("%")) return { pos: parseFloat(t) / 100, px: null };
      if (/deg|turn|rad|grad/.test(t)) return { pos: (parseAngle(t) || 0) / (2 * Math.PI), px: null };
      const n = parseFloat(t);
      return isNaN(n) ? { pos: null, px: null } : { pos: null, px: n };
    };
    if (rest.length === 0) g.stops.push({ color: col, ...toStop(null) });
    for (const t of rest.slice(0, 2)) g.stops.push({ color: col, ...toStop(t) });
  }
  // transparent stops take the hue of a neighbour so the fade has no grey fringe
  for (let i = 0; i < g.stops.length; i++) {
    if (g.stops[i].color === null) {
      const n = g.stops.slice(i + 1).find((s) => s.color !== null) || g.stops.slice(0, i).reverse().find((s) => s.color !== null);
      g.stops[i].color = n ? (n.color & 0x00ffffff) >>> 0 : 0;
    }
  }
  return g.stops.length ? g : null;
}
function keywordPos(v) {
  return { left: "0%", top: "0%", center: "50%", right: "100%", bottom: "100%" }[v] || v;
}

/** background layers, bottom-most first */
function parseBackground(cs, rect, mapUrl) {
  const img = cs.backgroundImage;
  if (!img || img === "none") return [];
  const layers = splitTop(img);
  const sizes = splitTop(cs.backgroundSize || "auto");
  const poss = splitTop(cs.backgroundPosition || "0% 0%");
  const reps = splitTop(cs.backgroundRepeat || "repeat");
  const pix = /pixelated|crisp-edges/.test(cs.imageRendering || "");
  const out = [];
  layers.forEach((layer, i) => {
    if (/gradient\(/i.test(layer)) {
      const g = parseGradient(layer);
      if (g) out.push(g);
      return;
    }
    const um = layer.match(/^url\(\s*(['"]?)(.*?)\1\s*\)$/i);
    if (!um) return;
    const src = mapUrl(um[2]);
    if (!src) return;
    out.push({
      kind: "img",
      url: src,
      size: sizes[i % sizes.length] || "auto",
      pos: (poss[i % poss.length] || "0% 0%").split(/\s+/),
      rep: reps[i % reps.length] || "repeat",
      rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
      pixelated: pix,
    });
  });
  return out.reverse();
}

function parseShadows(s) {
  if (!s || s === "none") return [];
  const out = [];
  for (const part of splitTop(s)) {
    const cm = part.match(COLOR_RE);
    const color = cm ? parseColor(cm[1]) : rgba(0, 0, 0, 255);
    if (color === null) continue;
    const rest = (cm ? part.replace(cm[1], " ") : part).trim();
    const inset = /\binset\b/.test(rest);
    const nums = rest.replace(/\binset\b/, "").trim().split(/\s+/).map(parseFloat).filter((n) => !isNaN(n));
    if (inset) continue; // inset shadows are not drawn
    out.push({ color, x: nums[0] || 0, y: nums[1] || 0, blur: nums[2] || 0, spread: nums[3] || 0 });
  }
  return out;
}

function parseBorder(cs) {
  const side = (w, st, c) => {
    if (st === "none" || st === "hidden") return [0, 0, "none"];
    const width = parseFloat(w) || 0;
    const col = parseColor(c);
    if (!col || width < 0.5 || cA(col) < 20) return [0, 0, "none"];
    return [width, col, st];
  };
  const t = side(cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor);
  const r = side(cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor);
  const b = side(cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor);
  const l = side(cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor);
  if (!t[0] && !r[0] && !b[0] && !l[0]) return null;
  return { w: [t[0], r[0], b[0], l[0]], c: [t[1], r[1], b[1], l[1]], s: [t[2] || "solid", r[2] || "solid", b[2] || "solid", l[2] || "solid"] };
}

function parseRadius(cs, rect) {
  const one = (v) => {
    const first = (v || "0").split(" ")[0];
    const n = parseFloat(first) || 0;
    return first.endsWith("%") ? (n / 100) * Math.min(rect.w, rect.h) : n;
  };
  return [one(cs.borderTopLeftRadius), one(cs.borderTopRightRadius), one(cs.borderBottomRightRadius), one(cs.borderBottomLeftRadius)];
}

function contentBox(cs, rect) {
  const pl = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth) || 0;
  const pr = parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth) || 0;
  const pt = parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth) || 0;
  const pb = parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth) || 0;
  return { x: rect.x + pl, y: rect.y + pt, w: Math.max(0, rect.w - pl - pr), h: Math.max(0, rect.h - pt - pb) };
}

/** object-fit / object-position for replaced content */
function fitImage(cs, rect, nw, nh) {
  const cb = contentBox(cs, rect);
  let dw = cb.w, dh = cb.h;
  const fit = cs.objectFit || "fill";
  if (nw > 0 && nh > 0) {
    if (fit === "contain" || fit === "cover" || fit === "scale-down") {
      const s = fit === "cover" ? Math.max(cb.w / nw, cb.h / nh) : Math.min(cb.w / nw, cb.h / nh);
      dw = nw * s; dh = nh * s;
      if (fit === "scale-down" && (nw < dw || nh < dh)) { dw = nw; dh = nh; }
    } else if (fit === "none") { dw = nw; dh = nh; }
  }
  const pos = (cs.objectPosition || "50% 50%").split(/\s+/);
  const off = (t, free) => (!t ? free / 2 : t.endsWith("%") ? (parseFloat(t) / 100) * free : parseFloat(t) || 0);
  return { cx: cb.x, cy: cb.y, cw: cb.w, ch: cb.h, dx: cb.x + off(pos[0], cb.w - dw), dy: cb.y + off(pos[1], cb.h - dh), dw, dh };
}

const SVG_PROPS = ["fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "opacity", "stop-color", "stop-opacity", "font-size", "font-family", "font-weight", "visibility", "color"];
function svgDataUrl(svg, win, rect) {
  try {
    const clone = svg.cloneNode(true);
    const src = [svg, ...svg.querySelectorAll("*")];
    const dst = [clone, ...clone.querySelectorAll("*")];
    const n = Math.min(src.length, dst.length, 1500);
    for (let i = 0; i < n; i++) {
      const cs = win.getComputedStyle(src[i]);
      for (const p of SVG_PROPS) {
        const v = cs.getPropertyValue(p);
        if (v) dst[i].style.setProperty(p, v);
      }
      if (cs.display === "none") dst[i].style.setProperty("display", "none");
    }
    // pull in <use href="#id"> / url(#id) targets defined elsewhere in the page (icon sprites)
    const ids = new Set();
    for (const u of clone.querySelectorAll("use")) {
      const h = u.getAttribute("href") || u.getAttribute("xlink:href") || "";
      if (h.startsWith("#")) ids.add(h.slice(1));
    }
    for (const el of dst.slice(0, n)) {
      for (const p of ["fill", "stroke", "mask", "clip-path", "filter"]) {
        const v = el.getAttribute(p) || el.style.getPropertyValue(p);
        const m = v && v.match(/url\(["']?#([^"')]+)/);
        if (m) ids.add(m[1]);
      }
    }
    if (ids.size) {
      const defs = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "defs");
      for (const id of ids) {
        if (clone.querySelector(`[id="${id.replace(/"/g, '\\"')}"]`)) continue;
        const el = svg.ownerDocument.getElementById(id);
        if (el) defs.appendChild(el.cloneNode(true));
      }
      if (defs.childNodes.length) clone.insertBefore(defs, clone.firstChild);
    }
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
    clone.setAttribute("width", String(Math.max(1, Math.round(rect.w))));
    clone.setAttribute("height", String(Math.max(1, Math.round(rect.h))));
    for (const p of ["position", "left", "top", "right", "bottom", "transform", "margin", "inset"]) clone.style.removeProperty(p);
    const xml = new XMLSerializer().serializeToString(clone);
    if (xml.length > 400000) return null;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
  } catch {
    return null;
  }
}

function intersect(a, b) {
  if (!a) return { x: b.x, y: b.y, w: b.w, h: b.h };
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.w, b.x + b.w), btm = Math.min(a.y + a.h, b.y + b.h);
  return { x, y, w: Math.max(0, r - x), h: Math.max(0, btm - y) };
}

function fontString(cs, size) {
  const italic = cs.fontStyle && cs.fontStyle !== "normal" ? "italic " : "";
  const w = /^\d+$/.test(cs.fontWeight) ? cs.fontWeight : cs.fontWeight === "bold" ? "700" : "400";
  return `${italic}${w} ${size}px ${cs.fontFamily || "sans-serif"}`;
}

function metaViewportWidth(doc) {
  const c = doc.querySelector('meta[name="viewport" i]')?.getAttribute("content") || "";
  const m = c.match(/(?:^|[,;\s])width\s*=\s*(\d+)/i);
  return m ? Number(m[1]) : 0;
}

function metaFlags(doc) {
  const v = doc.querySelector(`meta[name="${META_NAME}" i]`)?.getAttribute("content");
  return v == null ? null : new Set(v.toLowerCase().split(/[\s,]+/).filter(Boolean));
}

/** Make an absolute URL loadable (and canvas-readable) from the game origin. */
export function makeMapper(origin, pageUrl, base, lease = null) {
  let pageOrigin = null;
  try { pageOrigin = new URL(pageUrl).origin; } catch {}
  // Without a lease (a local file or one of the game's own pages) nothing is
  // fetched from another site: only inline data and the game's own files.
  const prox = (u) => lease ? `${origin}/p/${lease}/${u.protocol.slice(0, -1)}/${u.host}${u.pathname}${u.search}` : null;
  return (raw) => {
    if (!raw) return null;
    if (raw.startsWith("data:")) return raw.length <= 4 * 1024 * 1024 ? raw : null;
    if (raw.startsWith("blob:")) return null;
    if (pageOrigin === "null" || !origin) return null;
    let u;
    try { u = new URL(raw, base); } catch { return null; }
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.origin === origin) {
      if (/^\/(p|api)\//.test(u.pathname)) return lease ? u.href : null;
      // root-relative URL that only worked inside the proxied page
      if (pageOrigin && pageOrigin !== origin) return prox(new URL(u.pathname + u.search, pageOrigin));
      return u.href;
    }
    return prox(u);
  };
}

async function collectFontFaces(doc, mapUrl) {
  const out = [];
  const fixUrls = (cssText, base) => cssText.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, ref) => {
    if (/^data:/i.test(ref)) return m;
    let abs = ref;
    try { abs = new URL(ref, base).href; } catch {}
    return `url("${mapUrl(abs) || abs}")`;
  });
  const unreadable = [];
  const walk = (sheet, depth) => {
    let rules;
    try { rules = sheet.cssRules; } catch { if (sheet.href) unreadable.push(sheet.href); return; }
    const base = sheet.href || doc.baseURI;
    const visit = (list) => {
      for (let i = 0; i < list.length && out.length < 300; i++) {
        const r = list[i];
        if (r.type === 5) out.push(fixUrls(r.cssText, base));
        else if (r.type === 3 && depth < 4 && r.styleSheet) walk(r.styleSheet, depth + 1);
        else if ((r.type === 4 || r.type === 12) && r.cssRules) visit(r.cssRules);
      }
    };
    visit(rules);
  };
  for (let i = 0; i < doc.styleSheets.length; i++) walk(doc.styleSheets[i], 0);
  // cross-origin sheets (always the case inside the sandboxed scripts-mode page): read their text instead
  const seen = new Set();
  const grab = async (href, depth) => {
    if (seen.has(href) || seen.size > 40 || out.length >= 300) return;
    seen.add(href);
    let text = "";
    try {
      const r = await Promise.race([fetch(href), new Promise((_, rej) => setTimeout(() => rej(new Error("t")), 4000))]);
      if (!r.ok) return;
      text = await r.text();
    } catch { return; }
    for (const m of text.matchAll(/@font-face\s*\{[^}]*\}/gi)) if (out.length < 300) out.push(fixUrls(m[0], href));
    if (depth < 3) for (const m of text.matchAll(/@import\s+(?:url\()?\s*['"]?([^'")\s;]+)/gi)) {
      try { await grab(new URL(m[1], href).href, depth + 1); } catch {}
    }
  };
  await Promise.all(unreadable.map((h) => grab(h, 0)));
  return out;
}

const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
function graphemes(s) {
  if (seg) return Array.from(seg.segment(s), (x) => x.segment);
  return Array.from(s);
}

const tick = () => new Promise((r) => setTimeout(r, 0));

// ------------------------------------------------------------ the walk
async function extract(doc, win, opts, progress = () => {}) {
  const W = opts.layoutW;
  const docH = Math.max(doc.documentElement.scrollHeight, doc.body ? doc.body.scrollHeight : 0);
  const H = Math.round(Math.max(opts.viewH, Math.min(opts.maxH, docH)));
  const base = doc.baseURI || opts.pageUrl;
  const mapUrl = makeMapper(opts.origin, opts.pageUrl, base, opts.lease || null);
  const flags = metaFlags(doc);
  const title = doc.title || (() => { try { return new URL(opts.pageUrl).hostname; } catch { return ""; } })();

  const measure = doc.createElement("canvas").getContext("2d");
  const metricsCache = new Map();
  const metrics = (font, size) => {
    let m = metricsCache.get(font);
    if (!m) {
      measure.font = font;
      const a = measure.measureText("Mg"), x = measure.measureText("x");
      m = { asc: a.fontBoundingBoxAscent ?? size * 0.8, desc: a.fontBoundingBoxDescent ?? size * 0.2, xh: x.actualBoundingBoxAscent || size * 0.5 };
      metricsCache.set(font, m);
    }
    return m;
  };

  const paints = []; // {p, z, n}
  const glyphs = [];
  const blocks = [];
  const fonts = new Set();
  // Text styles shared by many glyphs: {tag, heading, family, weight, italic, size, spacing, shadow, rtl, under}
  const styles = [], styleIds = new Map();
  let order = 0, visited = 0, textNodes = 0;

  const rootCs = win.getComputedStyle(doc.documentElement);
  const bodyCs = doc.body ? win.getComputedStyle(doc.body) : rootCs;
  const rootBg = parseColor(rootCs.backgroundColor);
  const bodyBg = parseColor(bodyCs.backgroundColor);
  // CSS background propagation: html bg, else body bg, else white
  const pageBg = over(rootBg ?? bodyBg ?? WHITE, WHITE);
  let under0 = pageBg;
  if (doc.body && rootBg !== null && bodyBg !== null && rootBg !== bodyBg) {
    const r = doc.body.getBoundingClientRect();
    paints.push({ p: box(r.left, r.top, r.width, Math.max(r.height, H - r.top), bodyBg, [], null, [], 1, null, [0, 0, 0, 0]), z: -1e9, n: order++ });
    under0 = over(bodyBg, pageBg);
  }
  for (const cs of [rootCs, bodyCs]) {
    const layers = parseBackground(cs, { x: 0, y: 0, w: W, h: H }, mapUrl);
    if (layers.length) paints.push({ p: box(0, 0, W, H, null, layers, null, [], 1, null, [0, 0, 0, 0]), z: -1e9, n: order++ });
  }

  const range = doc.createRange();

  const styleOf = (cs, st, size, color, underline) => {
    const shadow = (cs.textShadow || "none") === "none" ? null : cs.textShadow;
    const rec = {
      tag: st.tag, heading: !!st.heading, family: cs.fontFamily || "", weight: Math.round(parseFloat(cs.fontWeight) || (cs.fontWeight === "bold" ? 700 : 400)),
      italic: cs.fontStyle === "italic" || /^oblique/.test(cs.fontStyle || ""), size, spacing: parseFloat(cs.letterSpacing) || 0,
      shadow, rtl: cs.direction === "rtl", under: st.under, color, underline,
    };
    const key = JSON.stringify(rec);
    let id = styleIds.get(key);
    if (id === undefined) { id = styles.length; styles.push(rec); styleIds.set(key, id); }
    return id;
  };

  const textNode = (node, cs, op, clip, st) => {
    const text = node.data;
    if (!text.trim() || glyphs.length >= opts.maxGlyphs) return;
    const size = parseFloat(cs.fontSize) || 16;
    if (size < 3) return;
    let color = parseColor(cs.webkitTextFillColor) ?? parseColor(cs.color);
    if ((cs.backgroundClip || cs.webkitBackgroundClip || "").includes("text")) {
      const g = parseBackground(cs, { x: 0, y: 0, w: 1, h: 1 }, () => null).find((l) => l.kind === "grad");
      if (g) color = g.stops[Math.floor(g.stops.length / 2)].color | 0xff000000;
    }
    if (color === null) return;
    const alpha = Math.round((cA(color) / 255) * op * 255);
    if (alpha < 10) return;
    color = (((alpha & 255) << 24) | (color & 0xffffff)) >>> 0;
    const font = fontString(cs, size);
    fonts.add(font);
    const fm = metrics(font, size);
    const tt = cs.textTransform;
    const deco = cs.textDecorationLine || "";
    const underline = deco.includes("underline"), strike = deco.includes("line-through");
    const sid = styleOf(cs, st, size, color, underline), tid = textNodes++, n = order - 0.5;
    let offset = 0, wordStart = true, prev = -1, space = false;
    for (const g of graphemes(text)) {
      const len = g.length;
      if (/^\s+$/.test(g)) { offset += len; wordStart = true; space = true; continue; }
      range.setStart(node, offset);
      range.setEnd(node, offset + len);
      offset += len;
      const rect = range.getClientRects()[0];
      let ch = g;
      if (tt === "uppercase") ch = ch.toUpperCase();
      else if (tt === "lowercase") ch = ch.toLowerCase();
      else if (tt === "capitalize" && wordStart) ch = ch.toUpperCase();
      wordStart = false;
      if (!rect || rect.width < 0.3 || rect.height < 1) continue;
      const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
      if (cx < 0 || cx > W || cy < 0 || cy > H) continue;
      if (clip && (cx < clip.x || cx > clip.x + clip.w || cy < clip.y || cy > clip.y + clip.h)) continue;
      const baseline = rect.top + (rect.height - (fm.asc + fm.desc)) / 2 + fm.asc;
      if ((underline || strike) && prev >= 0 && Math.abs(glyphs[prev].base - baseline) < 1 && rect.left > glyphs[prev].x) glyphs[prev].uw = rect.left - glyphs[prev].x;
      glyphs.push({ ch, x: rect.left, y: rect.top, w: rect.width, h: rect.height, base: baseline, font, size, xh: fm.xh, color, underline, strike, s: sid, t: tid, sp: space, z: st.z, n });
      space = false;
      prev = glyphs.length - 1;
      if (glyphs.length >= opts.maxGlyphs) return;
    }
  };

  const controlText = (el, cs, rect, op, clip, st) => {
    const type = (el.type || "").toLowerCase();
    if (["checkbox", "radio", "range", "color", "file", "hidden", "image"].includes(type)) return;
    let text = "", color = parseColor(cs.color);
    const tag = el.tagName.toLowerCase();
    if (tag === "select") text = el.selectedOptions?.[0]?.text ?? "";
    else if (el.value) text = type === "password" ? "•".repeat(el.value.length) : el.value;
    else if (el.placeholder) {
      // Some forms show a floating label instead and fade the placeholder in only on focus.
      const ph = win.getComputedStyle(el, "::placeholder");
      const pop = parseFloat(ph.opacity);
      if (ph.visibility === "hidden" || pop < 0.05) return;
      text = el.placeholder;
      color = parseColor(ph.color) ?? color;
      if (color !== null && pop < 1) color = ((Math.round(cA(color) * pop) << 24) | (color & 0xffffff)) >>> 0;
    }
    text = text.split("\n")[0].slice(0, 120);
    if (!text || color === null) return;
    const size = parseFloat(cs.fontSize) || 14;
    const font = fontString(cs, size);
    fonts.add(font);
    const fm = metrics(font, size);
    measure.font = font;
    const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.borderLeftWidth) || 0);
    const tw = measure.measureText(text).width;
    let x = rect.x + pad;
    if (cs.textAlign === "center" || ["submit", "button", "reset"].includes(type)) x = rect.x + (rect.w - tw) / 2;
    const lh = fm.asc + fm.desc;
    const y = tag === "textarea" ? rect.y + (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.borderTopWidth) || 0) : rect.y + (rect.h - lh) / 2;
    const c = ((Math.round((cA(color) / 255) * op * 255) << 24) | (color & 0xffffff)) >>> 0;
    const sid = styleOf(cs, { ...st, tag: "span", heading: false }, size, c, false), tid = textNodes++, n = order - 0.5;
    let space = false;
    for (const ch of graphemes(text)) {
      const cw = measure.measureText(ch).width;
      if (!ch.trim()) space = true;
      else if (x + cw <= rect.x + rect.w - 2 && glyphs.length < opts.maxGlyphs) {
        if (!clip || (x > clip.x && x < clip.x + clip.w)) {
          glyphs.push({ ch, x, y, w: cw, h: lh, base: y + fm.asc, font, size, xh: fm.xh, color: c, underline: false, strike: false, s: sid, t: tid, sp: space, z: st.z, n });
          space = false;
        }
      }
      x += cw;
    }
  };

  const walk = async (el, st) => {
    if (glyphs.length >= opts.maxGlyphs && paints.length > 8000) return;
    const tag = el.tagName.toLowerCase();
    if (SKIP.has(tag)) return;
    const cs = win.getComputedStyle(el);
    if (cs.display === "none") return;
    if (++visited % 300 === 0) {
      progress("Reading the page", 0.5 + Math.min(0.3, visited / 30000));
      await tick();
    }
    const opv = parseFloat(cs.opacity);
    const op = st.op * (isNaN(opv) ? 1 : opv);
    if (op < 0.02) return;
    const visible = cs.visibility !== "hidden" && cs.visibility !== "collapse";
    const r = el.getBoundingClientRect();
    const rect = { x: r.left, y: r.top, w: r.width, h: r.height };
    let z = st.z;
    if (cs.position !== "static") z = cs.zIndex !== "auto" ? parseInt(cs.zIndex, 10) || 0 : st.z + 0.001;
    const onPage = rect.x < W && rect.x + rect.w > 0 && rect.y < H && rect.y + rect.h > 0;
    const isRoot = el === doc.documentElement || el === doc.body;
    let blockIdx = st.block, under = st.under, mine = -1;
    const role = (el.getAttribute("role") || "").toLowerCase();
    const heading = st.heading || /^h[1-3]$/.test(tag) || (role === "heading" && /^[123]$/.test(el.getAttribute("aria-level") || ""));

    if (visible && onPage && rect.w > 0.5 && rect.h > 0.5 && !isRoot) {
      const radius = parseRadius(cs, rect);
      const textClip = (cs.backgroundClip || cs.webkitBackgroundClip || "").includes("text");
      const bg = textClip ? null : parseColor(cs.backgroundColor);
      const layers = textClip ? [] : parseBackground(cs, rect, mapUrl);
      const border = parseBorder(cs);
      const shadows = parseShadows(cs.boxShadow);
      const hasFill = (bg !== null && cA(bg) > 8) || layers.length > 0;
      if (hasFill || border || shadows.length) {
        const b = box(rect.x, rect.y, rect.w, rect.h, bg, layers, border, shadows, op, st.clip, radius);
        b.tag = tag;
        b.under = under;
        if (tag === "button" || (tag === "input" && ["button", "submit", "reset", "image"].includes((el.type || "").toLowerCase())) || role === "button") b.control = "button";
        else if (tag === "textarea" || tag === "select" || tag === "input" || ["textbox", "searchbox", "combobox", "listbox", "spinbutton"].includes(role)) b.control = "field";
        paints.push({ p: b, z, n: order++ });
      }
      // what colour does this element look like against its surroundings?
      let look = under;
      if (bg !== null) look = over(bg, under, op);
      const grad = layers.find((l) => l.kind === "grad");
      if (grad) {
        let rs = 0, gs = 0, bs = 0;
        for (const s of grad.stops) { const c = over(s.color, look, op); rs += cR(c); gs += cG(c); bs += cB(c); }
        const n = grad.stops.length;
        look = rgba(rs / n, gs / n, bs / n);
      }
      const contrast = dist(look, under);
      let visibleEdge = false;
      if (border) for (let i = 0; i < 4; i++) if (border.w[i] >= 1 && dist(over(border.c[i], under, op), under) > 22) visibleEdge = true;
      for (const s of shadows) if (cA(s.color) / 255 >= 0.06 && (s.blur >= 2 || Math.abs(s.y) >= 1)) visibleEdge = true;
      const standsOut = layers.some((l) => l.kind === "img") || contrast > 10 || visibleEdge;

      if (tag === "img") {
        const src = el.complete && el.naturalWidth > 0 ? mapUrl(el.currentSrc || el.src) : null;
        if (src) {
          const f = fitImage(cs, rect, el.naturalWidth, el.naturalHeight);
          const ariaHidden = !!el.closest('[aria-hidden="true" i]');
          const content = !ariaHidden && role !== "none" && role !== "presentation" &&
            (!el.hasAttribute("alt") || !!(el.alt.trim() || (el.getAttribute("aria-label") || "").trim() || (el.getAttribute("aria-labelledby") || "").trim()));
          paints.push({ p: { k: "image", tag: "img", x: f.cx, y: f.cy, w: f.cw, h: f.ch, src, dx: f.dx, dy: f.dy, dw: f.dw, dh: f.dh, nw: el.naturalWidth, nh: el.naturalHeight, fit: cs.objectFit || "fill", radius, opacity: op, clip: st.clip, feature: content, alt: (el.alt || "").replace(/\s+/g, " ").trim().slice(0, 100), under, pixelated: /pixelated|crisp/.test(cs.imageRendering) }, z, n: order++ });
        }
      } else if (tag === "svg") {
        const src = svgDataUrl(el, win, rect);
        if (src) paints.push({ p: { k: "image", tag: "div", x: rect.x, y: rect.y, w: rect.w, h: rect.h, src, dx: rect.x, dy: rect.y, dw: rect.w, dh: rect.h, radius: [0, 0, 0, 0], opacity: op, clip: st.clip }, z, n: order++ });
      } else if (tag === "canvas") {
        let src = null;
        try { if (el.width > 0 && el.height > 0) src = el.toDataURL(); } catch {}
        if (src && src.length > 200) paints.push({ p: { k: "image", tag: "div", x: rect.x, y: rect.y, w: rect.w, h: rect.h, src, dx: rect.x, dy: rect.y, dw: rect.w, dh: rect.h, radius, opacity: op, clip: st.clip }, z, n: order++ });
      } else if (tag === "video") {
        const src = el.poster ? mapUrl(el.poster) : null;
        const f = fitImage(cs, rect, 0, 0);
        if (src) {
          paints.push({ p: { k: "image", tag: "div", x: f.cx, y: f.cy, w: f.cw, h: f.ch, src, dx: f.cx, dy: f.cy, dw: f.cw, dh: f.ch, radius, opacity: op, clip: st.clip, fit: cs.objectFit || "contain", poster: true }, z, n: order++ });
        } else {
          // No poster: the game draws a frame from the video itself, over a dark stand-in.
          paints.push({ p: Object.assign(box(rect.x, rect.y, rect.w, rect.h, rgba(20, 20, 26), [], null, [], op, st.clip, radius), { tag: "div", under }), z, n: order++ });
          const source = el.currentSrc || el.getAttribute("src") || Array.from(el.querySelectorAll("source")).map((s) => s.getAttribute("src")).find(Boolean);
          let film = null;
          try { film = source ? mapUrl(new URL(source, doc.baseURI).href) : null; } catch {}
          if (film && !/^(blob|data):/i.test(film)) paints.push({ p: { k: "image", tag: "div", x: f.cx, y: f.cy, w: f.cw, h: f.ch, src: film, dx: f.cx, dy: f.cy, dw: f.cw, dh: f.ch, radius, opacity: op, clip: st.clip, fit: cs.objectFit || "contain", poster: true }, z, n: order++ });
        }
      } else if (tag === "iframe" || tag === "embed" || tag === "object") {
        paints.push({ p: Object.assign(box(rect.x, rect.y, rect.w, rect.h, rgba(226, 228, 234), [], null, [], op, st.clip, radius), { tag: "div", under }), z, n: order++ });
      }
      if (tag === "input" || tag === "textarea" || tag === "select") controlText(el, cs, rect, op, st.clip, { z, under });

      let kind = null;
      if (flags && el.getAttribute("data-destroy") === "back") kind = null;
      else if (REPLACED.has(tag)) kind = "image";
      else if (CONTROLS.has(tag) && (standsOut || tag !== "button")) kind = "control";
      else if (standsOut) kind = "box";
      const area = st.clip ? intersect(st.clip, rect) : rect;
      if (kind && area.w >= 6 && area.h >= 6 && blocks.length < 3000) {
        blocks.push({ x: area.x, y: area.y, w: area.w, h: area.h, kind, parent: st.block, radius: radius[0], post: blocks.length, canDetach: area.w * area.h < 0.28 * W * opts.viewH && area.h < 800 });
        blockIdx = mine = blocks.length - 1;
      }
      if (hasFill) under = look;
    }

    if (REPLACED.has(tag) || tag === "select" || tag === "textarea") {
      if (mine >= 0) blocks[mine].post = blocks.length - 1;
      return;
    }
    let clip = st.clip;
    if (!isRoot && (cs.overflowX !== "visible" || cs.overflowY !== "visible") && cs.overflowX !== "") {
      clip = intersect(clip, rect);
      const rad = parseRadius(cs, rect);
      if (rad.some((v) => v > 0.5) && Math.abs(clip.w - rect.w) < 1 && Math.abs(clip.h - rect.h) < 1) clip.r = rad;
    }
    const child = { op, clip, z, block: blockIdx, under: isRoot ? under0 : under, heading };
    const own = { z, tag, heading, under: child.under };
    // a closed <details> keeps a layout box for its hidden content but never paints it
    const closedDetails = tag === "details" && !el.open;
    if (cs.contentVisibility === "hidden") { if (mine >= 0) blocks[mine].post = blocks.length - 1; return; }
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (closedDetails && !(n.nodeType === 1 && n.localName === "summary")) continue;
      if (n.nodeType === 3) { if (visible) textNode(n, cs, op, clip, own); }
      else if (n.nodeType === 1) await walk(n, child);
    }
    // open shadow roots (web components)
    if (el.shadowRoot) for (let n = el.shadowRoot.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) { if (visible) textNode(n, cs, op, clip, own); }
      else if (n.nodeType === 1) await walk(n, child);
    }
    if (mine >= 0) blocks[mine].post = blocks.length - 1;
  };

  progress("Reading the page", 0.5);
  await walk(doc.documentElement, { op: 1, clip: null, z: 0, block: -1, under: under0, heading: false });
  paints.sort((a, b) => a.z - b.z || a.n - b.n);
  const level = {
    url: opts.pageUrl,
    title,
    width: W,
    height: H,
    docHeight: docH,
    contentWidth: Math.min(W, Math.max(doc.documentElement.clientWidth, doc.documentElement.scrollWidth)),
    base: pageBg,
    paints: paints.map((p) => Object.assign(p.p, { z: p.z, n: p.n })),
    glyphs,
    styles,
    blocks,
    fontFaces: await collectFontFaces(doc, mapUrl),
    fonts: [...fonts].slice(0, 60),
  };
  if (flags && flags.has("solid")) level.solid = true;
  return level;
}

function box(x, y, w, h, bg, layers, border, shadows, opacity, clip, radius) {
  return { k: "box", x, y, w, h, radius, bg, layers, border, shadows, opacity, clip };
}

// ------------------------------------------------------------ ::before / ::after -> real spans
// A DOM walk never sees pseudo-elements (icon fonts, decorative bars, badges). Copy each one's computed
// style onto a real <span> in the same place and switch the pseudo off, so the walk measures it.
const NO_PSEUDO = new Set(["img", "input", "textarea", "select", "video", "canvas", "iframe", "svg", "br", "hr", "embed", "object", "option"]);
function pseudoText(content) {
  if (!content || content === "none" || content === "normal") return null;
  let out = "", any = false;
  const re = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g;
  let m;
  while ((m = re.exec(content))) {
    any = true;
    out += (m[1] ?? m[2]).replace(/\\([0-9a-fA-F]{1,6})\s?/g, (x, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\\(.)/g, "$1");
  }
  if (!any && /url\(/.test(content)) return { url: (content.match(/url\(\s*(['"]?)(.*?)\1\s*\)/) || [])[2] || null, text: "" };
  return any ? { text: out } : null;
}
function materializePseudos(doc, win, limit = 1500) {
  const style = doc.createElement("style");
  style.textContent = "[data-daw-pb]::before{content:none!important}[data-daw-pa]::after{content:none!important}";
  let made = 0;
  const els = doc.body ? doc.body.getElementsByTagName("*") : [];
  const todo = [];
  for (let i = 0; i < els.length && i < 12000 && todo.length < limit; i++) {
    const el = els[i];
    if (NO_PSEUDO.has(el.localName) || el.namespaceURI !== "http://www.w3.org/1999/xhtml") continue;
    for (const which of ["::before", "::after"]) {
      const cs = win.getComputedStyle(el, which);
      const c = pseudoText(cs.content);
      if (!c || cs.display === "none") continue;
      todo.push({ el, which, cs, c });
    }
  }
  // read every style first, then write, so the writes don't force a relayout per element
  const plans = todo.map(({ el, which, cs, c }) => {
    const props = [];
    for (let i = 0; i < cs.length; i++) {
      const k = cs[i];
      if (k === "content" || k.startsWith("--")) continue;
      props.push([k, cs.getPropertyValue(k)]);
    }
    return { el, which, c, props };
  });
  for (const { el, which, c, props } of plans) {
    const span = doc.createElement("span");
    span.setAttribute("data-daw-pseudo", which);
    for (const [k, v] of props) span.style.setProperty(k, v);
    if (c.url) {
      span.style.backgroundImage = `url("${c.url}")`;
      span.style.backgroundSize = "contain";
      span.style.backgroundRepeat = "no-repeat";
      if (span.style.display === "inline") span.style.display = "inline-block";
    }
    span.textContent = c.text;
    if (which === "::before") { el.insertBefore(span, el.firstChild); el.setAttribute("data-daw-pb", ""); }
    else { el.appendChild(span); el.setAttribute("data-daw-pa", ""); }
    made++;
  }
  (doc.head || doc.documentElement).appendChild(style);
  return made;
}

// ------------------------------------------------------------ React streaming SSR
// Streamed pages put each Suspense boundary's real content in <div hidden id="S:n"> and leave
// <!--$?--><template id="B:n"></template>fallback<!--/$--> in place; an inline script swaps them.
// Without that script (static mode, or a page whose scripts die in the sandbox) do the swap here.
function revealStreamed(doc) {
  let moved = 0;
  for (let pass = 0; pass < 8; pass++) {
    const segs = [...doc.querySelectorAll('div[hidden][id^="S:"]')];
    let changed = false;
    for (const seg of segs) {
      const id = seg.id.slice(2);
      const tpl = doc.getElementById("B:" + id);
      if (!tpl || !tpl.parentNode) continue;
      const parent = tpl.parentNode;
      let end = null, depth = 0;
      for (let x = tpl.nextSibling; x; x = x.nextSibling) {
        if (x.nodeType !== 8) continue;
        const d = x.data;
        if (d === "/$") { if (depth === 0) { end = x; break; } depth--; }
        else if (d === "$" || d === "$?" || d === "$!") depth++;
      }
      for (let x = tpl.nextSibling; x && x !== end; ) { const nx = x.nextSibling; parent.removeChild(x); x = nx; }
      while (seg.firstChild) parent.insertBefore(seg.firstChild, end);
      const start = tpl.previousSibling;
      if (start && start.nodeType === 8 && start.data === "$?") start.data = "$";
      tpl.remove();
      seg.remove();
      moved++;
      changed = true;
    }
    if (!changed) break;
  }
  return moved;
}

// ------------------------------------------------------------ settle a live page before reading it
// Chrome may stop animation frames in a sandboxed frame it is not painting (hidden, behind the page,
// or in a background view): never wait on one alone.
function nextFrame(n = 1) {
  return new Promise((r) => {
    let done = false;
    const go = () => { if (!done) { done = true; r(); } };
    setTimeout(go, 80 * n);
    try { const step = (k) => requestAnimationFrame(() => (k > 1 ? step(k - 1) : go())); step(n); } catch {}
  });
}

async function settle(doc, win, opts) {
  try { revealStreamed(doc); } catch (e) { console.warn("[daw] streamed reveal failed", e); }
  const st = doc.createElement("style");
  st.textContent = "*,*::before,*::after{animation-play-state:paused!important;animation-delay:-1ms!important;animation-duration:1ms!important;animation-iteration-count:1!important;transition:none!important;caret-color:transparent!important}html{scroll-behavior:auto!important}";
  (doc.head || doc.documentElement).appendChild(st);
  for (const img of doc.images) if (img.loading === "lazy") img.loading = "eager";
  // walk the viewport down the page so IntersectionObserver-driven lazy content loads
  const maxH = Math.min(opts.maxH, doc.documentElement.scrollHeight);
  for (let y = 0; y < maxH; y += Math.max(300, opts.viewH * 0.8)) {
    win.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 60));
  }
  win.scrollTo(0, 0);
  const race = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
  await race(doc.fonts ? doc.fonts.ready : Promise.resolve(), 4000);
  await race(Promise.all(Array.from(doc.images).map((i) => (i.complete ? null : new Promise((r) => { i.addEventListener("load", r, { once: true }); i.addEventListener("error", r, { once: true }); })))), 7000);
  await nextFrame(2);
  try { materializePseudos(doc, win); } catch (e) { console.warn("[daw] pseudo pass failed", e); }
  await nextFrame();
  // anything still faded in by a never-run animation
  for (const el of doc.querySelectorAll("[style*='opacity']")) {
    if (/opacity\s*:\s*0(\.0+)?\s*(;|$)/.test(el.getAttribute("style") || "")) { el.style.opacity = "1"; el.style.transform = "none"; }
  }
  try { revealScrolled(doc, win, maxH); } catch (e) { console.warn("[daw] reveal pass failed", e); }
}

// Sections that fade in as they scroll into view wait for an IntersectionObserver,
// and a browser that is not painting the hidden frame never runs one. Content
// still invisible in the page's flow after the scroll walk is shown as it would
// be once seen. Menus, dialogs, tooltips and stacked slides are positioned out of
// the flow (or marked hidden) and stay as they are.
function revealScrolled(doc, win, maxH) {
  const SKIP_ROLES = /^(dialog|alertdialog|menu|menubar|listbox|tooltip|tabpanel|status|alert)$/;
  let seen = 0;
  const walker = doc.createTreeWalker(doc.body || doc.documentElement, 1);
  for (let el = walker.currentNode; el && seen < 20000; el = walker.nextNode(), seen++) {
    const cs = win.getComputedStyle(el);
    if (cs.display === "none") continue;
    if (!(parseFloat(cs.opacity) < 0.05)) continue;
    if (cs.position === "absolute" || cs.position === "fixed") continue;
    if (el.closest('[hidden],[aria-hidden="true" i],[inert],dialog:not([open])')) continue;
    if (SKIP_ROLES.test((el.getAttribute("role") || "").toLowerCase())) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 24 || r.top + win.scrollY > maxH) continue;
    if (!((el.textContent || "").trim() || el.querySelector("img,video,svg,canvas,picture") || /^(img|video|svg|canvas|picture)$/i.test(el.tagName))) continue;
    el.style.setProperty("opacity", "1", "important");
    const t = cs.transform;
    // a slide-in offset (translate, or a slight scale) is undone; any other transform is kept
    const m = /^matrix\(([^)]+)\)$/.exec(t);
    if (m) {
      const [a, b, c, d] = m[1].split(",").map(Number);
      if (Math.abs(b) < 1e-6 && Math.abs(c) < 1e-6 && a > 0.5 && a < 1.5 && d > 0.5 && d < 1.5) el.style.setProperty("transform", "none", "important");
    }
  }
}

// ------------------------------------------------------------ scripts-mode agent (inside the proxied iframe)
// Proxied pages live at /p/<lease>/<proto>/<host><path>. The lease is the
// short-lived permission the game obtained for this import.
const PROXIED = /^\/p\/([0-9a-f]{64})\/(https?)\/([^/]+)(\/.*)?$/;
let REAL_URL = null, LEASE = null;
function realPageUrl() {
  if (REAL_URL) return REAL_URL;
  const m = location.pathname.match(PROXIED);
  return m ? `${m[2]}://${m[3]}${m[4] || "/"}${location.search}${location.hash}` : location.href;
}
/** Front-end routers read location.pathname: show them the real path instead of /p/<proto>/<host>/… */
function restorePath() {
  const m = location.pathname.match(PROXIED);
  if (!m) return;
  REAL_URL = realPageUrl();
  LEASE = m[1];
  try { history.replaceState(history.state, "", (m[4] || "/") + location.search + location.hash); } catch {}
}

/** Root-relative URLs would hit the game origin without a Referer to route them; send them to /p/. */
// ------------------------------------------------------------ cookies
// The sandboxed page has no cookies of its own (opaque origin): document.cookie
// is kept in memory for the page's scripts and never leaves the frame, as in
// Destroy Any Website. (Sending a site's cookies back made sites personalise the
// copy: Wikipedia showed its US fundraising banner.)
const JAR = new Map(); // name -> {value, httpOnly}
function jarSet(line) {
  const [pair, ...attrs] = String(line).split(";");
  const i = pair.indexOf("=");
  const name = (i < 0 ? "" : pair.slice(0, i)).trim(), value = (i < 0 ? pair : pair.slice(i + 1)).trim();
  if (!name && !value) return;
  const gone = attrs.some((a) => {
    const [k, v = ""] = a.split("=").map((x) => x.trim());
    if (/^max-age$/i.test(k)) return Number(v) <= 0;
    if (/^expires$/i.test(k)) { const t = Date.parse(v); return Number.isFinite(t) && t < Date.now(); }
    return false;
  });
  if (gone) { JAR.delete(name); return; }
  JAR.set(name, { value, httpOnly: false });
}
const jarLine = () => [...JAR].map(([k, c]) => (k ? `${k}=${c.value}` : c.value)).join("; ");

function patchNetwork() {
  if (!REAL_URL) return;
  const real = new URL(REAL_URL);
  const PFX = `/p/${LEASE}/${real.protocol.slice(0, -1)}/${real.host}`;
  const SITE = real.origin;
  const fix = (u) => {
    if (u == null) return u;
    const s = typeof u === "string" ? u : u instanceof URL ? u.href : null;
    if (s === null) return u;
    if (s.startsWith("/") && !s.startsWith("//")) return /^\/p\//.test(s) ? s : PFX + s;
    try {
      const a = new URL(s, document.baseURI);
      if (a.origin === location.origin && !/^\/p\//.test(a.pathname)) return location.origin + PFX + a.pathname + a.search + a.hash;
      if (a.origin === SITE) return location.origin + PFX + a.pathname + a.search + a.hash;
    } catch {}
    return s;
  };
  // Stylesheets and scripts from other hosts go through the proxy as well (their
  // CORS checks fail from the sandbox's "null" origin).
  const fixSub = (u) => {
    const s = fix(u);
    if (typeof s !== "string") return s;
    try {
      const a = new URL(s, document.baseURI);
      if ((a.protocol === "http:" || a.protocol === "https:") && a.origin !== location.origin)
        return `${location.origin}/p/${LEASE}/${a.protocol.slice(0, -1)}/${a.host}${a.pathname}${a.search}${a.hash}`;
    } catch {}
    return s;
  };
  const SUB = /\b(stylesheet|preload|modulepreload|prefetch)\b/i;
  const fixSet = (v) => String(v).split(",").map((p) => { const t = p.trim().split(/\s+/); t[0] = fix(t[0]); return t.join(" "); }).join(", ");
  const ours = (u) => { try { const a = new URL(String(u), document.baseURI); return a.origin === location.origin && a.pathname.startsWith(`/p/${LEASE}/`); } catch { return false; } };
  const ofetch = window.fetch;
  window.fetch = function (input, init) {
    // same-origin mode can never succeed from the opaque sandbox origin; the proxy answers CORS for everything
    if (input instanceof Request) {
      const n = fix(input.url);
      if (n !== input.url || input.mode === "same-origin" || input.mode === "navigate") input = new Request(n, { method: input.method, headers: input.headers, body: input.method === "GET" || input.method === "HEAD" ? undefined : input.body, mode: "cors", credentials: input.credentials, cache: input.cache, redirect: input.redirect, signal: input.signal, duplex: "half" });
    } else input = fix(input);
    if (init && init.mode === "same-origin") init = { ...init, mode: "cors" };
    const url = input instanceof Request ? input.url : input;
    // the proxy answers with a wildcard CORS policy, which credentialed requests cannot use
    if (ours(url)) init = { ...init, credentials: "omit" };
    return ofetch.call(this, input, init);
  };
  const oopen = XMLHttpRequest.prototype.open, osend = XMLHttpRequest.prototype.send;
  const xhrUrl = new WeakMap();
  XMLHttpRequest.prototype.open = function (method, url, ...rest) { const n = fix(url); xhrUrl.set(this, n); return oopen.call(this, method, n, ...rest); };
  XMLHttpRequest.prototype.send = function (body) {
    if (ours(xhrUrl.get(this))) { try { this.withCredentials = false; } catch {} }
    return osend.call(this, body);
  };
  if (navigator.sendBeacon) { const ob = navigator.sendBeacon.bind(navigator); navigator.sendBeacon = (u, d) => ob(fix(u), d); }
  const hook = (C, prop, f = fix) => {
    if (!C) return;
    const d = Object.getOwnPropertyDescriptor(C.prototype, prop);
    if (!d || !d.set) return;
    Object.defineProperty(C.prototype, prop, { ...d, set(v) { d.set.call(this, f(v)); } });
  };
  hook(window.HTMLImageElement, "src"); hook(window.HTMLImageElement, "srcset", fixSet);
  hook(window.HTMLScriptElement, "src", fixSub);
  if (window.HTMLLinkElement) {
    const d = Object.getOwnPropertyDescriptor(HTMLLinkElement.prototype, "href");
    if (d?.set) Object.defineProperty(HTMLLinkElement.prototype, "href", { ...d, set(v) { d.set.call(this, SUB.test(this.rel || "") ? fixSub(v) : fix(v)); } });
  }
  hook(window.HTMLIFrameElement, "src"); hook(window.HTMLSourceElement, "src"); hook(window.HTMLSourceElement, "srcset", fixSet);
  hook(window.HTMLMediaElement, "src"); hook(window.HTMLVideoElement, "poster"); hook(window.HTMLEmbedElement, "src");
  hook(window.HTMLObjectElement, "data"); hook(window.HTMLFormElement, "action");
  const oset = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    const n = String(name).toLowerCase();
    if (this.namespaceURI === "http://www.w3.org/1999/xhtml") {
      const sub = (n === "src" && this.localName === "script") || (n === "href" && this.localName === "link" && SUB.test(this.getAttribute("rel") || ""));
      if (sub) value = fixSub(String(value));
      else if (n === "src" || n === "href" || n === "action" || n === "poster" || n === "data") value = fix(String(value));
      else if (n === "srcset") value = fixSet(value);
    }
    return oset.call(this, name, value);
  };
  // apps push/replace their own real paths (location now shows the real path); just never let it crash
  for (const k of ["pushState", "replaceState"]) {
    const o = history[k];
    history[k] = function (st, t, u) { try { return o.call(this, st, t, u); } catch (e) { try { return o.call(this, st, t); } catch {} } };
  }
  // Markup inserted with innerHTML never passes the setters above: route its
  // root-relative addresses once the elements arrive.
  const rootRelative = (v) => typeof v === "string" && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/p/");
  const fixElement = (el) => {
    for (const name of ["src", "href", "poster", "data", "action"]) {
      const v = el.getAttribute(name);
      if (rootRelative(v)) oset.call(el, name, fix(v));
    }
    const ss = el.getAttribute("srcset");
    if (ss && /(^|,)\s*\/(?!\/)/.test(ss)) oset.call(el, "srcset", fixSet(ss));
  };
  try {
    new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) {
        if (n.nodeType !== 1) continue;
        fixElement(n);
        if (n.firstElementChild) for (const el of n.querySelectorAll("[src],[href],[srcset],[poster]")) fixElement(el);
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  } catch {}
}

/** The sandboxed page has an opaque origin: document.cookie and Web Storage throw. Give scripts memory-backed ones. */
function shimStorage() {
  const mem = () => {
    const m = new Map();
    return {
      get length() { return m.size; },
      key: (i) => [...m.keys()][i] ?? null,
      getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null),
      setItem: (k, v) => { m.set(String(k), String(v)); },
      removeItem: (k) => { m.delete(String(k)); },
      clear: () => m.clear(),
    };
  };
  for (const name of ["localStorage", "sessionStorage"]) {
    let ok = true;
    try { void window[name]; } catch { ok = false; }
    if (!ok) { const store = mem(); try { Object.defineProperty(window, name, { configurable: true, get: () => store }); } catch {} }
  }
  let ok = true;
  try { void document.cookie; } catch { ok = false; }
  if (!ok) {
    try {
      Object.defineProperty(Document.prototype, "cookie", {
        configurable: true,
        get: () => jarLine(),
        set: (v) => jarSet(v),
      });
    } catch {}
  }
}

function startAgent() {
  if (window.__playfieldAgent) return;
  window.__playfieldAgent = true;
  try { shimStorage(); } catch (e) { console.warn("[daw] storage shim failed", e); }
  try { restorePath(); } catch (e) { console.warn("[daw] path restore failed", e); }
  try { patchNetwork(); } catch (e) { console.warn("[daw] patch failed", e); }
  let started = false, resized = null, said = false;
  const send = (m) => parent.postMessage(m, "*");
  const alive = () => { if (!started && !said) { said = true; send({ type: "daw:alive" }); } };
  // Client-rendered apps keep building the page after "load": wait until the DOM has been quiet for a
  // moment (and has some content), at most ~9s after load.
  const ready = () => {
    const t0 = Date.now();
    let last = Date.now();
    const mo = new MutationObserver(() => { last = Date.now(); });
    try { mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true }); } catch {}
    const tick = () => {
      const quiet = Date.now() - last, text = (document.body && document.body.innerText || "").length;
      if ((quiet > 700 && (text > 40 || Date.now() - t0 > 3000)) || Date.now() - t0 > 9000) { mo.disconnect(); alive(); }
      else setTimeout(tick, 150);
    };
    setTimeout(tick, 300);
  };
  if (document.readyState === "complete") ready();
  else addEventListener("load", ready, { once: true });
  setTimeout(alive, 12000); // a hanging sub-resource must not stall everything

  addEventListener("message", async (e) => {
    if (e.source !== parent) return;
    const d = e.data;
    if (!d || typeof d.type !== "string") return;
    if (d.type === "daw:resized") { if (resized) resized(d.opts); return; }
    if (d.type !== "daw:extract" || started) return;
    started = true;
    let opts = d.opts;
    try {
      if (d.askWidth) {
        const w = metaViewportWidth(document);
        opts = await new Promise((res) => {
          resized = res;
          send({ type: "daw:width", width: w });
          setTimeout(() => res(opts), 1500);
        });
        await nextFrame();
      }
      send({ type: "daw:progress", msg: "Waiting for the page", p: 0.1 });
      await settle(document, window, opts);
      const level = await extract(document, window, { ...opts, origin: location.origin, lease: LEASE, pageUrl: realPageUrl() }, (msg, p) => send({ type: "daw:progress", msg, p }));
      send({ type: "daw:level", level });
    } catch (err) {
      send({ type: "daw:error", message: String((err && err.message) || err) });
    }
  });
}

export { extract, settle, parseColor, metaViewportWidth, revealStreamed, materializePseudos, startAgent };

/** Inside a proxied page loaded in the game's hidden frame, start talking to the game. */
export function startAgentIfProxied() {
  if (typeof window !== "undefined" && window.parent !== window && PROXIED.test(location.pathname)) startAgent();
}
