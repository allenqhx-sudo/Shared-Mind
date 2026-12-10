import test from "node:test";
import assert from "node:assert/strict";
import {signedLeases} from "./signed-leases.mjs";

test("signed read passes expire, cannot be forged and keep the 64-hex shape", async () => {
  const leases = signedLeases("s".repeat(40)), other = signedLeases("t".repeat(40));
  const {lease, expires} = await leases.mint("u", 1000);
  assert.match(lease, /^[0-9a-f]{64}$/);
  assert.equal(expires, 1000 + 4 * 60_000);
  assert.equal(await leases.check(lease, 2000), true);
  assert.equal(await leases.check(lease, expires + 1), false);
  assert.equal(await other.check(lease, 2000), false);
  assert.equal(await leases.check(lease.slice(0, 63) + (lease[63] === "0" ? "1" : "0"), 2000), false);
  assert.equal(await leases.check("x", 2000), false);
  assert.throws(() => signedLeases("short"));
});
