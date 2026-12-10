// Node transport for the local preview. The deployed Worker supplies its native fetch.
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import {BlockList, isIP} from "node:net";
import {Readable} from "node:stream";
import {proxyTarget} from "./page-proxy.mjs";
import {readError} from "./reader-limit.mjs";

function subnets(networks, family) {
  const list = new BlockList();
  for (const cidr of networks.split(/\s+/)) {
    const [address, bits] = cidr.split("/");
    list.addSubnet(address, Number(bits), family);
  }
  return list;
}

// IANA IPv4 Special-Purpose Address Registry, multicast and reserved space.
// Azure's host-service address is also local to the hosting network.
const specialV4 = subnets(
  "0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 168.63.129.16/32 169.254.0.0/16 " +
  "172.16.0.0/12 192.0.0.0/24 192.0.2.0/24 192.31.196.0/24 192.52.193.0/24 192.88.99.0/24 " +
  "192.168.0.0/16 192.175.48.0/24 198.18.0.0/15 198.51.100.0/24 203.0.113.0/24 224.0.0.0/4 240.0.0.0/4",
  "ipv4"
);
// Currently allocated RIR prefixes in IANA's IPv6 Global Unicast Address
// Assignments. New allocations require an explicit update. Translation,
// mapped, tunnel, reserved and scoped prefixes are outside these ranges.
const allocatedV6 = subnets(
  "2001:200::/23 2001:400::/22 2001:800::/21 2001:1200::/23 2001:1400::/22 2001:1800::/22 " +
  "2001:1c00::/23 2001:2000::/19 2001:4000::/21 2001:4800::/22 2001:4c00::/23 2001:5000::/20 " +
  "2001:8000::/18 2003::/18 2400::/11 2600::/12 2610::/23 2620::/23 2630::/12 2800::/12 2a00::/11 2c00::/12",
  "ipv6"
);
const specialV6 = subnets("2001:db8::/32 2620:4f:8000::/48", "ipv6");

function publicAddress(record) {
  const {address, family} = record ?? {};
  if (typeof address !== "string" || address.includes("%") || isIP(address) !== family) return false;
  if (family === 4) return !specialV4.check(address, "ipv4");
  return family === 6 && allocatedV6.check(address, "ipv6") && !specialV6.check(address, "ipv6");
}

// An exhibition LAN can assign globally routable addresses, especially IPv6.
// Exclude the machine's own directly attached networks in the station transport.
function connectedNetworks() {
  const list = new BlockList();
  for (const records of Object.values(os.networkInterfaces())) {
    for (const nic of records ?? []) {
      const address = nic.address.split("%",1)[0], version = isIP(address);
      if (!version) continue;
      const bits = nic.cidr?.split("/")[1];
      if (!bits || !/^\d+$/.test(bits)) {
        throw readError(503,"renderer_unavailable","The capture computer could not verify its network settings. Try again later.");
      }
      list.addSubnet(address, Number(bits), version === 4 ? "ipv4" : "ipv6");
    }
  }
  return list;
}

function resolvePublic(hostname, signal, denyConnected) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal?.throwIfAborted();
    signal?.addEventListener("abort", abort, {once:true});
    // Query the absolute name and both address families, without ADDRCONFIG.
    dns.lookup(hostname + ".", {all:true, family:0, hints:0}, (error, records) => {
      signal?.removeEventListener("abort", abort);
      if (signal?.aborted) return;
      if (error) return reject(error);
      let networks;
      if (denyConnected) {
        try { networks = connectedNetworks(); } catch {
          return reject(readError(503,"renderer_unavailable","The capture computer could not verify its network settings. Try again later."));
        }
      }
      if (!records?.length || !records.every(record => publicAddress(record) &&
          !networks?.check(record.address,record.family === 4 ? "ipv4" : "ipv6"))) {
        return reject(readError(403, "source_denied", "This site does not resolve exclusively to public addresses."));
      }
      resolve(records.find(record => record.family === 4) ?? records[0]);
    });
  });
}

function upstreamResponse(incoming) {
  const headers = new Headers();
  for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
    headers.append(incoming.rawHeaders[i], incoming.rawHeaders[i + 1]);
  }
  const status = incoming.statusCode;
  if ([204, 205, 304].includes(status)) {
    incoming.destroy();
    return new Response(null, {status, headers});
  }
  if (status === 200 && (headers.get("Content-Encoding") ?? "identity").trim().toLowerCase() !== "identity") {
    throw new Error("Source returned an unsolicited content encoding.");
  }
  const body = Readable.toWeb(incoming, {strategy:{highWaterMark:65536, size:chunk => chunk.byteLength}});
  return new Response(body, {status, headers});
}

// Node transport for the page proxy in local preview. The deployed Worker
// uses its native fetch, whose egress cannot reach private networks. Here,
// every DNS answer must be public and the socket is pinned to the checked one.
export async function devPublicFetch(input, init = {}) {
  const url = proxyTarget(String(input));
  const method = init.method ?? "GET";
  if (!["GET", "HEAD", "POST"].includes(method) || (method !== "POST" && init.body != null) ||
      (init.redirect ?? "manual") !== "manual" || (init.credentials ?? "omit") !== "omit") {
    throw new TypeError("The preview proxy requires an anonymous manual-redirect GET, HEAD or POST.");
  }
  const {signal} = init;
  const {address, family} = await resolvePublic(url.hostname, signal, init.denyConnected === true);
  signal?.throwIfAborted();

  const tls = url.protocol === "https:";
  const transport = tls ? https : http;
  const headers = {};
  for (const [key, value] of new Headers(init.headers)) {
    if (!["host", "connection", "content-length", "transfer-encoding", "cookie", "authorization", "proxy-authorization"].includes(key)) headers[key] = value;
  }
  headers["accept-encoding"] = "identity";
  headers.accept ??= "*/*";
  const body = init.body == null ? null : Buffer.from(init.body instanceof Uint8Array ? init.body : new Uint8Array(init.body));
  if (body) headers["content-length"] = String(body.length);
  return new Promise((resolve, reject) => {
    const request = transport.request(url, {
      method, agent:false, family, autoSelectFamily:false, signal,
      ...(tls ? {servername:url.hostname, rejectUnauthorized:true} : {}),
      headers,
      // Keep the original Host and TLS identity. The socket receives exactly
      // the checked address, even if DNS changes between lookup and connect.
      lookup(hostname, options, callback) {
        if (hostname !== url.hostname) return callback(new Error("Unexpected socket hostname."));
        if (options.all) callback(null, [{address, family}]);
        else callback(null, address, family);
      }
    }, incoming => {
      try { resolve(upstreamResponse(incoming)); }
      catch (error) { incoming.destroy(); reject(error); }
    });
    request.once("upgrade", (_response, socket) => {
      socket.destroy();
      reject(new Error("Protocol upgrades are unsupported."));
    });
    request.once("error", reject);
    request.end(body ?? undefined);
  });
}
