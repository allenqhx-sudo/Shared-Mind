import {approvedPageURL} from "../server/page-origins.mjs";
import {EDITION_URL} from "./default-edition.mjs";
import {pageTrackingKey} from "./page-tracking.mjs";

const invalid = "Enter a publicly accessible HTTP or HTTPS URL.";
const privateLink = "Use a public page that opens without signing in. Links with access tokens or sign-in details cannot be used to create a room.";
const reservedSuffix = /(?:^|\.)(?:localhost|localdomain|local|lan|internal|intranet|home|corp|test|example|invalid|onion|arpa)$/i;
const sensitivePath = /(?:^|\/)(?:\.git|\.env|wp-admin|wp-login\.php|oauth2?|sign-?in|log-?in|sign-?out|log-?out|password-reset)(?:\/|$)/i;
const sensitiveKey = /^(?:(?:.*[_-])?(?:token|secret|password|passwd|signature|credential|sessionid)|auth|authorization|api[_-]?key|access[_-]?key|sig|x-amz-.+|x-goog-.+|samlresponse|code_verifier)$/i;

function checkPath(path) {
  if (sensitivePath.test(path) || /[\\\u0000-\u001f\u007f]/u.test(path)) throw Error(privateLink);
}

function cleanQuery(params) {
  let changed = false;
  for (const key of [...params.keys()]) {
    if (sensitiveKey.test(key)) throw Error(privateLink);
    if (pageTrackingKey(key)) {
      params.delete(key);
      changed = true;
    }
  }
  return changed;
}

// Shared URL checks also apply when joining a previously imported room.
export function publicMapURL(input, documentOnly=false) {
  if (typeof input !== "string" || !input || input.length > 2048 || input !== input.trim() ||
      /[\\\s\u0000-\u001f\u007f]/u.test(input)) throw Error(invalid);
  let url, path;
  try {
    url = new URL(input);
    path = decodeURIComponent(url.pathname);
  } catch { throw Error(invalid); }
  const host = url.hostname.toLowerCase();
  if (!["http:", "https:"].includes(url.protocol) || url.port || url.username || url.password ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(host) ||
      reservedSuffix.test(host) || ["r.jina.ai", "s.jina.ai"].includes(host)) throw Error(invalid);
  if(documentOnly&&/^#!?\//.test(url.hash))throw Error("This page uses a script-based route. Use a direct link to the content, or import an HTML file or Safari web archive that contains it.");
  checkPath(path);
  cleanQuery(url.searchParams);
  // A hash router identifies a different page; ordinary anchors only select
  // a position within the same article. Apply the same privacy rules to both
  // the document and the route before sending or recording the address.
  if (/^#!?\//.test(url.hash)) {
    const prefix = url.hash.startsWith("#!") ? "!" : "";
    const route = url.hash.slice(1+prefix.length).split("#", 1)[0];
    const queryAt = route.indexOf("?");
    const pathPart = queryAt < 0 ? route : route.slice(0, queryAt);
    let decodedPath;
    try { decodedPath = decodeURIComponent(pathPart); } catch { throw Error(invalid); }
    checkPath(decodedPath);
    const params = new URLSearchParams(queryAt < 0 ? "" : route.slice(queryAt + 1));
    const cleaned = cleanQuery(params);
    url.hash = prefix + (cleaned ? pathPart + (params.size ? "?" + params.toString() : "") : route);
  } else {
    url.hash = "";
  }
  return url;
}

export function publicDocumentURL(input){return publicMapURL(input,true);}

export function pastedMapURL(input, documentOnly=true) {
  const value = String(input ?? "").trim();
  return publicMapURL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : "https://" + value,documentOnly);
}

export function isCuratedPage(url) {
  if (url.href === EDITION_URL) return true;
  try { approvedPageURL(url.href); return true; }
  catch { return false; }
}
