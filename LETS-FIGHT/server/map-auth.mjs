import firebase from "../src/firebase-config.mjs";

const issuer = "https://securetoken.google.com/" + firebase.projectId;
const jwksURL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const algorithm = {name:"RSASSA-PKCS1-v1_5", hash:"SHA-256"};
const text = new TextDecoder("utf-8", {fatal:true});
const encoder = new TextEncoder();
const unauthorized = () => Object.assign(Error("Your session expired. Sign in again to import a page."), {status:401});
const unavailable = () => Object.assign(Error("Your sign-in could not be verified. Try again later."), {status:503});

function bytes(part) {
  if (!/^[A-Za-z0-9_-]+$/.test(part) || part.length % 4 === 1) throw unauthorized();
  return Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
}

function claims(request, time) {
  const auth = request.headers.get("Authorization") || "";
  if (auth.length > 16384 || !/^Bearer /i.test(auth)) throw unauthorized();
  const segments = auth.slice(7).split(".");
  if (segments.length !== 3) throw unauthorized();
  try {
    const [head, body, signature] = segments;
    const h = JSON.parse(text.decode(bytes(head))), p = JSON.parse(text.decode(bytes(body)));
    if (h.alg !== "RS256" || typeof h.kid !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(h.kid) ||
      h.crit !== undefined || h.b64 !== undefined || p.aud !== firebase.projectId || p.iss !== issuer ||
      typeof p.sub !== "string" || !p.sub.length || p.sub.length > 128 ||
      !Number.isSafeInteger(p.exp) || p.exp <= time || !Number.isSafeInteger(p.iat) || p.iat < 0 ||
      p.iat > time || !Number.isSafeInteger(p.auth_time) || p.auth_time < 0 || p.auth_time > time ||
      p.auth_time > p.iat || p.exp <= p.iat ||
      (p.nbf !== undefined && (!Number.isSafeInteger(p.nbf) || p.nbf > time))) throw unauthorized();
    return {kid:h.kid, uid:p.sub, message:encoder.encode(head + "." + body), signature:bytes(signature)};
  } catch { throw unauthorized(); }
}

function cacheSeconds(headers) {
  const policy = headers.get("Cache-Control") || "";
  if (/\b(?:no-store|no-cache)\b/i.test(policy)) return 0;
  const seconds = Number(/(?:^|,)\s*max-age\s*=\s*"?(\d+)/i.exec(policy)?.[1] || 0);
  const age = Number(headers.get("Age") || 0);
  return Math.max(0, Math.min(86400, seconds - (Number.isFinite(age) ? age : seconds)));
}

// Each worker isolate caches only imported PUBLIC keys, never request data or
// tokens. Discard expired keys even if the key service is temporarily offline.
export function createMapUserVerifier(fetchKeys = (...args) => fetch(...args), now = Date.now) {
  let keys = new Map(), expires = 0, checkedAt = 0;
  async function refresh() {
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetchKeys(jwksURL, {headers:{Accept:"application/json"}, credentials:"omit",
        redirect:"manual", signal:controller.signal});
      if (!response.ok) throw unavailable();
      const set = await response.json();
      if (!Array.isArray(set.keys) || !set.keys.length || set.keys.length > 32) throw unavailable();
      const next = new Map();
      for (const key of set.keys) {
        if (key.kty !== "RSA" || key.alg !== "RS256" || key.use !== "sig" || typeof key.kid !== "string") continue;
        next.set(key.kid, await crypto.subtle.importKey("jwk", key, algorithm, false, ["verify"]));
      }
      if (!next.size) throw unavailable();
      keys = next;
      checkedAt = now();
      expires = checkedAt + cacheSeconds(response.headers) * 1000;
    } catch { throw unavailable(); }
    finally { clearTimeout(timeout); }
  }
  return async function verify(request) {
    const time = now(), jwt = claims(request, Math.floor(time / 1000));
    // A rotating key may appear before the previous keyset expires. Coalesce
    // unknown-kid refreshes by time so invalid tokens cannot trigger one each.
    if (time >= expires || (!keys.has(jwt.kid) && time - checkedAt >= 60000)) await refresh();
    const key = keys.get(jwt.kid);
    if (!key || !(await crypto.subtle.verify(algorithm, key, jwt.signature, jwt.message))) throw unauthorized();
    return jwt.uid;
  };
}

export const verifyMapUser = createMapUserVerifier();
