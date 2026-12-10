// Read passes for a deployment without D1 (a plain Cloudflare Worker): the
// pass carries its own expiry and an HMAC of it, so nothing is stored. Same
// 4-minute lifetime and the same 64-hex shape as the D1 passes.
const enc = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");

export function signedLeases(secret, ttl = 4 * 60_000) {
  if (typeof secret !== "string" || secret.length < 32) throw Error("signedLeases needs a secret of at least 32 characters");
  const key = crypto.subtle.importKey("raw", enc.encode(secret), {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
  const sign = async expHex => hex(await crypto.subtle.sign("HMAC", await key, enc.encode(expHex))).slice(0, 48);
  return {
    async mint(_uid, now) {
      const expires = now + ttl, expHex = expires.toString(16).padStart(16, "0");
      return {lease: expHex + await sign(expHex), expires};
    },
    async check(lease, now) {
      if (typeof lease !== "string" || !/^[0-9a-f]{64}$/.test(lease)) return false;
      const expHex = lease.slice(0, 16);
      return parseInt(expHex, 16) > now && await sign(expHex) === lease.slice(16);
    },
  };
}
