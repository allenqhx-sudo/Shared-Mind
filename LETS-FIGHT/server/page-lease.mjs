// A page lease is the short-lived permission a signed-in player gets to read
// one website through the page proxy. The browser keeps the random lease in
// the proxied path (/p/<lease>/…); only its SHA-256 is stored.
import {readError} from "./reader-limit.mjs";

export const LEASE_TTL = 4 * 60_000;
const maxOwnerLeases = 6, maxLeases = 240;
export const leasePattern = /^[0-9a-f]{64}$/;
const utf8 = new TextEncoder();

function hex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function leaseHash(lease) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(lease))));
}

function expire(db, now) {
  return db.prepare("DELETE FROM page_leases WHERE expires <= ?").bind(now);
}

// The caller supplies a UID verified from the player's Firebase ID token.
export async function mintPageLease(db, uid, now = Date.now()) {
  if (typeof uid !== "string" || !uid || uid.length > 128 || /[\u0000-\u001f\u007f]/u.test(uid))
    throw readError(401, "login_required");
  const lease = hex(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await leaseHash(lease);
  // D1 serializes the batch: capacity is checked inside the INSERT itself.
  const results = await db.batch([expire(db, now), db.prepare(
    "INSERT INTO page_leases (lease_hash,owner,expires) SELECT ?,?,? " +
    "WHERE (SELECT COUNT(*) FROM page_leases WHERE owner=?) < ? AND (SELECT COUNT(*) FROM page_leases) < ? RETURNING 1 AS issued"
  ).bind(hash, uid, now + LEASE_TTL, uid, maxOwnerLeases, maxLeases)]);
  if (!results[1].results.length) throw readError(429, "reader_rate_limited", undefined, 30);
  return {lease, expires: now + LEASE_TTL};
}

// Proxied pages make many requests. A verified lease is remembered by this
// Worker instance until it expires, so D1 is read once per lease and instance.
const known = new Map();
export async function checkPageLease(db, lease, now = Date.now()) {
  if (typeof lease !== "string" || !leasePattern.test(lease)) return false;
  const cached = known.get(lease);
  if (cached !== undefined) {
    if (cached > now) return true;
    known.delete(lease);
    return false;
  }
  if (!db) return false;
  const row = await db.prepare("SELECT expires FROM page_leases WHERE lease_hash=? AND expires>?")
    .bind(await leaseHash(lease), now).first();
  if (!row) return false;
  if (known.size > 2000) known.clear();
  known.set(lease, Number(row.expires));
  return true;
}

export function forgetPageLeases() {
  known.clear();
}
