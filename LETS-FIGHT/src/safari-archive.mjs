import {LOCAL_HTML_MAX_BYTES, SAFARI_ARCHIVE_MAX_BYTES} from "./map-input.mjs";

const maxImageTotal = 8 * 1024 * 1024;
const formatError = () => Error("This Safari web archive could not be read. Choose a web archive saved by Safari or an HTML file.");
const ascii = new TextDecoder();
const utf16 = new TextDecoder("utf-16be");

// Only follow the known archive fields. Response records, subframe archives and
// arbitrary nested objects are never deserialized. Reference traversal is bounded
// by the fixed main-resource/subresource schema.
function binaryPlist(bytes) {
  const trailer = bytes.length - 32;
  if (trailer < 9 || ascii.decode(bytes.subarray(0, 8)) !== "bplist00") throw formatError();
  function number(at, width, stop) {
    if (width < 1 || width > 8 || at < 0 || at + width > stop) throw formatError();
    let n = 0;
    for (let i = 0; i < width; i++) n = n * 256 + bytes[at + i];
    if (!Number.isSafeInteger(n)) throw formatError();
    return n;
  }
  const offsetWidth = bytes[trailer + 6], refWidth = bytes[trailer + 7];
  const count = number(trailer + 8, 8, bytes.length), root = number(trailer + 16, 8, bytes.length);
  const table = number(trailer + 24, 8, bytes.length);
  if (!count || count > 60000 || root >= count || offsetWidth < 1 || offsetWidth > 8 ||
      refWidth < 1 || refWidth > 8 || table < 9 || table + count * offsetWidth > trailer) throw formatError();

  function field(ref) {
    if (!Number.isInteger(ref) || ref < 0 || ref >= count) throw formatError();
    let at = number(table + ref * offsetWidth, offsetWidth, trailer);
    if (at < 8 || at >= table) throw formatError();
    const tag = bytes[at++], type = tag >> 4;
    let length = tag & 15;
    if (length === 15) {
      const integer = bytes[at++];
      if ((integer >> 4) !== 1 || (integer & 15) > 3) throw formatError();
      const width = 2 ** (integer & 15);
      length = number(at, width, table);
      at += width;
    }
    const unit = type === 13 ? 2 * refWidth : type === 10 ? refWidth : type === 6 ? 2 : 1;
    if (length > (table - at) / unit) throw formatError();
    return {type, length, at};
  }
  function string(ref) {
    if (ref === undefined) return "";
    const {type, length, at} = field(ref);
    if ((type !== 5 && type !== 6) || length > 8192) throw formatError();
    const wide = type === 6;
    return (wide ? utf16 : ascii).decode(bytes.subarray(at, at + length * (wide ? 2 : 1)));
  }
  function dict(ref) {
    const {type, length, at} = field(ref);
    if (type !== 13 || length > 64) throw formatError();
    const entries = new Map();
    for (let i = 0; i < length; i++) {
      const keyRef = number(at + i * refWidth, refWidth, table);
      if (field(keyRef).length > 80) throw formatError();
      const key = string(keyRef);
      if (entries.has(key)) throw formatError();
      entries.set(key, number(at + (i + length) * refWidth, refWidth, table));
    }
    return entries;
  }
  function references(ref) {
    if (ref === undefined) return [];
    const {type, length, at} = field(ref);
    if (type !== 10 || length > 2048) throw formatError();
    return Array.from({length}, (_, i) => number(at + i * refWidth, refWidth, table));
  }
  function data(ref) {
    const {type, length, at} = field(ref);
    if (type !== 4) throw formatError();
    return bytes.subarray(at, at + length);
  }
  return {root, dict, string, references, data};
}

function textData(bytes, encoding) {
  let decoder;
  try { decoder = new TextDecoder(encoding || "utf-8"); }
  catch { decoder = new TextDecoder(); }
  return decoder.decode(bytes);
}
function archiveURL(value, base) {
  if (!value || value.length > 8192) return;
  try {
    const url = new URL(value, base);
    if (!["https:", "http:", "file:"].includes(url.protocol)) return;
    url.hash = "";
    return url.href;
  } catch { return; }
}
const imageMimes = new Set(["image/jpeg", "image/png", "image/webp"]);
function dataUri(bytes, mime) {
  const parts = [];
  for (let start = 0; start < bytes.length; start += 24576)
    parts.push(btoa(String.fromCharCode(...bytes.subarray(start, start + 24576))));
  return "data:" + mime + ";base64," + parts.join("");
}

function imageReferences(img) {
  const candidates = [];
  function addSet(el) {
    const set = el.getAttribute("srcset") || el.getAttribute("data-srcset") || "";
    if (set.length > 8192 || set.includes("data:")) return;
    for (const entry of set.split(",").slice(0, 12)) {
      const url = entry.trim().split(/\s+/)[0];
      if (url) candidates.push(url);
    }
  }
  if (img.parentElement?.localName === "picture") {
    for (const source of img.parentElement.querySelectorAll(":scope > source")) {
      const media = source.getAttribute("media");
      if (!media || globalThis.matchMedia?.(media).matches) addSet(source);
    }
  }
  addSet(img);
  candidates.push(img.getAttribute("data-src"), img.getAttribute("src"));
  return candidates;
}

export async function readSafariArchive(file) {
  if (!Number.isSafeInteger(file?.size) || file.size < 1 || file.size > SAFARI_ARCHIVE_MAX_BYTES)
    throw Error("Safari web archives must be 32 MiB or smaller.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length !== file.size || bytes.length > SAFARI_ARCHIVE_MAX_BYTES) throw formatError();
  const plist = binaryPlist(bytes), archive = plist.dict(plist.root);
  const main = plist.dict(archive.get("WebMainResource"));
  const get = (resource, key) => plist.string(resource.get(key));
  const mime = resource => get(resource, "WebResourceMIMEType").split(";")[0].trim().toLowerCase();
  if (!["text/html", "application/xhtml+xml"].includes(mime(main)))
    throw Error("The main document in this archive is not HTML. Choose an archive that contains the web page.");
  const mainData = plist.data(main.get("WebResourceData"));
  if (mainData.length > LOCAL_HTML_MAX_BYTES) throw Error("The main HTML document in this archive exceeds 8 MiB. Choose a shorter page.");
  const html = textData(mainData, get(main, "WebResourceTextEncodingName"));
  const pageURL = archiveURL(get(main, "WebResourceURL"));
  const resources = new Map();
  for (const ref of plist.references(archive.get("WebSubresources"))) {
    const item = plist.dict(ref), kind = mime(item);
    if (kind !== "text/css" && !imageMimes.has(kind)) continue;
    const url = archiveURL(get(item, "WebResourceURL"), pageURL);
    if (url && !resources.has(url)) resources.set(url, {item, kind});
  }
  function prepareArchive(root) {
    if (root.querySelectorAll("*").length > 50000) throw Error("The archived page has too many elements. Choose a shorter page.");
    const base = archiveURL(root.querySelector("base[href]")?.getAttribute("href"), pageURL) || pageURL;
    const asset = url => resources.get(archiveURL(url, base));
    let cssBytes = 0, imageBytes = 0;
    const cached = new Map();
    for (const link of root.querySelectorAll('link[rel~="stylesheet" i][href]')) {
      const resource = asset(link.getAttribute("href"));
      if (!resource || resource.kind !== "text/css" || link.hasAttribute("disabled")) continue;
      const data = plist.data(resource.item.get("WebResourceData"));
      if (data.length > 200 * 1024 || cssBytes + data.length > 768 * 1024) continue;
      cssBytes += data.length;
      const css = textData(data, get(resource.item, "WebResourceTextEncodingName"));
      const media = (link.getAttribute("media") || "").trim();
      if (media && (media.length > 250 || /[{};@]/.test(media))) continue;
      const style = root.ownerDocument.createElement("style");
      style.textContent = media ? "@media " + media + " {\n" + css + "\n}" : css;
      link.replaceWith(style);
    }
    for (const img of root.querySelectorAll("img")) {
      if (img.closest('[hidden], [aria-hidden="true" i]')) continue;
      const resource = imageReferences(img).map(asset).find(r => imageMimes.has(r?.kind));
      if (!resource) continue;
      let uri = cached.get(resource);
      if (!uri) {
        const data = plist.data(resource.item.get("WebResourceData"));
        if (data.length > 1536 * 1024 || imageBytes + data.length > maxImageTotal || cached.size >= 64) continue;
        imageBytes += data.length;
        uri = dataUri(data, resource.kind);
        cached.set(resource, uri);
      }
      img.setAttribute("src", uri);
    }
  }
  return {html, styles:"", prepareArchive};
}
