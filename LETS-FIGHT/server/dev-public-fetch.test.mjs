import assert from "node:assert/strict";
import test from "node:test";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import {Duplex} from "node:stream";
import {isIP} from "node:net";
import {devPublicFetch} from "./dev-public-fetch.mjs";

const page = "https://www.example.org/article";
const v4 = "93.184.215.14", v6 = "2606:4700:4700::1111";
const record = address => ({address, family:isIP(address)});
function addresses(t, values) {
  return t.mock.method(dns, "lookup", (_host, _options, callback) => {
    queueMicrotask(() => callback(null, values));
  });
}

// Exercise the real Node ClientRequest, Host generation and response stream.
// Its per-request agent is connected to an in-memory wire at the socket boundary.
function wire(t, transport, response) {
  const packets = [];
  const connection = t.mock.method(transport.Agent.prototype, "createConnection", () => {
    return new Duplex({
      read() {},
      write(chunk, _encoding, done) {
        packets.push(chunk.toString("latin1"));
        if (packets.join("").includes("\r\n\r\n")) {
          this.push(Buffer.from(response));
          this.push(null);
        }
        done();
      }
    });
  });
  return {connection, packets};
}

test("checks all DNS records once and pins the selected IP on the actual TLS request", async t => {
  const dnsCalls = addresses(t, [record(v6), record(v4)]);
  const {connection, packets} = wire(t, https,
    "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 5\r\n\r\nhello");
  const response = await devPublicFetch(page, {
    method:"GET", redirect:"manual", credentials:"omit", headers:{
      Host:"changed.example.org", Authorization:"discard", Cookie:"discard", Referer:"discard",
      "Proxy-Authorization":"discard", "X-Api-Key":"discard", "User-Agent":"discard", Accept:"text/html"
    }
  });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "hello");
  assert.equal(response.headers.get("content-type"), "text/html");
  assert.equal(dnsCalls.mock.callCount(), 1);
  assert.deepEqual(dnsCalls.mock.calls[0].arguments.slice(0, 2), ["www.example.org.", {all:true, family:0, hints:0}]);
  assert.equal(connection.mock.callCount(), 1);
  const [options] = connection.mock.calls[0].arguments;
  assert.equal(options.servername, "www.example.org");
  assert.equal(options.rejectUnauthorized, true);
  assert.equal(options.autoSelectFamily, false);
  const pinned = (host, args) => new Promise((resolve, reject) =>
    options.lookup(host, args, (err, ...result) => err ? reject(err) : resolve(result)));
  assert.deepEqual(await pinned(options.host, {}), [v4, 4]);
  assert.deepEqual(await pinned(options.host, {all:true}), [[record(v4)]]);
  await assert.rejects(pinned("other.example.org", {}), /hostname/);
  assert.equal(dnsCalls.mock.callCount(), 1);
  const request = packets.join("");
  assert.match(request, /^GET \/article HTTP\/1.1\r\n/);
  assert.match(request, /\r\nHost: www\.example\.org\r\n/i);
  assert.match(request, /\r\nAccept: text\/html\r\n/i);
  assert.match(request, /\r\nAccept-Encoding: identity\r\n/i);
  // The proxy chooses the browser-like headers; account secrets never leave.
  assert.match(request, /\r\nUser-Agent: discard\r\n/i);
  assert.doesNotMatch(request, /Authorization|Cookie|changed\.example/i);
});

test("plain HTTP supports IPv6-only hosts and returns an unfollowed redirect", async t => {
  const lookup = addresses(t, [record(v6)]);
  const {connection} = wire(t, http,
    "HTTP/1.1 302 Found\r\nLocation: https://another.example.org/\r\nContent-Length: 0\r\n\r\n");
  const response = await devPublicFetch(page.replace("https:", "http:"));
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "https://another.example.org/");
  await response.body.cancel();
  assert.equal(connection.mock.callCount(), 1);
  assert.equal(connection.mock.calls[0].arguments[0].family, 6);
  assert.equal(lookup.mock.callCount(), 1);
});

test("a single non-public or malformed DNS answer prevents any transport request", async t => {
  const request = t.mock.method(https, "request", () => assert.fail("unexpected connection"));
  let answers = [];
  t.mock.method(dns, "lookup", (_host, _options, done) => done(null, answers));
  for (const address of [
    "0.1.2.3", "10.0.0.1", "100.127.255.255", "127.0.0.1", "168.63.129.16", "169.254.1.1",
    "172.31.255.255", "192.0.0.9", "192.0.2.1", "192.31.196.1", "192.52.193.1", "192.88.99.2",
    "192.168.1.1", "192.175.48.1", "198.19.255.255", "198.51.100.1", "203.0.113.1", "239.1.2.3",
    "255.255.255.255", "::", "::1", "::ffff:127.0.0.1", "64:ff9b::c0a8:0101", "100::1",
    "2001::1", "2001:db8::1", "2002::1", "2620:4f:8000::1", "3ffe::1", "3fff::1",
    "5f00::1", "fc00::1", "fe80::1%lo", "ff02::1", v6 + "%lo", "invalid"
  ]) {
    answers = [record(v4), record(address)];
    await assert.rejects(devPublicFetch(page), {status:403, code:"source_denied"}, address);
  }
  for (const invalid of [[], [null], [{family:4, address:v6}]]) {
    answers = invalid;
    await assert.rejects(devPublicFetch(page), {status:403, code:"source_denied"});
  }
  assert.equal(request.mock.callCount(), 0);
});

test("refuses credentials, local URLs, alternate methods and follow-mode before DNS", async t => {
  const lookup = t.mock.method(dns, "lookup", () => assert.fail("unexpected lookup"));
  for (const url of ["ftp://www.example.org/x", "http://local.test/", "http://[::1]/",
    "http://127.0.0.1/", "https://user:password@www.example.org/", "https://www.example.org:8000/"]) {
    await assert.rejects(devPublicFetch(url));
  }
  for (const init of [{method:"PUT"}, {redirect:"follow"}, {credentials:"include"}, {body:"anything"}]) {
    await assert.rejects(devPublicFetch(page, init), TypeError);
  }
  assert.equal(lookup.mock.callCount(), 0);
});

test("cancellation before or during DNS never opens a socket after the lookup completes", async t => {
  let finishDns;
  const lookup = t.mock.method(dns, "lookup", (_name, _options, done) => { finishDns = done; });
  const connection = t.mock.method(https, "request", () => assert.fail("unexpected connection"));
  const controller = new AbortController();
  const pending = devPublicFetch(page, {signal:controller.signal});
  controller.abort();
  await assert.rejects(pending, {name:"AbortError"});
  finishDns(null, [record(v4)]);
  await assert.rejects(devPublicFetch(page, {signal:controller.signal}), {name:"AbortError"});
  assert.equal(lookup.mock.callCount(), 1);
  assert.equal(connection.mock.callCount(), 0);
});

test("cancelling an in-flight response destroys its socket and stops the body reader", async t => {
  addresses(t, [record(v4)]);
  let socket;
  t.mock.method(http.Agent.prototype, "createConnection", () => {
    socket = new Duplex({read() {}, write(_chunk, _encoding, done) {
      this.push(Buffer.from("HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\nabc"));
      done();
    }});
    return socket;
  });
  const controller = new AbortController();
  const response = await devPublicFetch(page.replace("https:", "http:"), {signal:controller.signal});
  const reading = response.text();
  controller.abort();
  await assert.rejects(reading);
  assert.ok(socket.destroyed);
});
