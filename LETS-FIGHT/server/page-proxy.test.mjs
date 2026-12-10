import test from "node:test";
import assert from "node:assert/strict";
import {createPageProxy,proxyTarget,attrText} from "./page-proxy.mjs";
import {DevHTMLRewriter} from "./dev-html-rewriter.mjs";
import {createPreviewFrameDB} from "./dev-frame-db.mjs";
import {forgetPageLeases} from "./page-lease.mjs";

const GAME = "https://playfield.example.net";
const agentPath = "/playfield-agent-0123456789abcdef01234567.js";

function site(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({url, init});
    const route = routes[url];
    if (!route) return new Response("missing", {status: 404});
    return typeof route === "function" ? route(init) : new Response(route.body, {status: route.status ?? 200, headers: route.headers});
  };
  return {fetch, calls};
}

let players = 0;
async function setup(routes, {now = () => Date.now(), verify} = {}) {
  const player = "player-" + ++players;
  verify ??= async () => player;
  forgetPageLeases();
  const web = site(routes);
  const proxy = createPageProxy({fetch: web.fetch, Rewriter: DevHTMLRewriter, db: createPreviewFrameDB(), agentPath, verify, now});
  const mint = (body = {url: "https://museum.example.org/hall"}, headers = {}) => proxy.handle(new Request(GAME + "/api/page-lease", {
    method: "POST", body: JSON.stringify(body),
    headers: {origin: GAME, "content-type": "application/json", authorization: "Bearer token", ...headers}}));
  return {proxy, web, mint};
}

const html = (body, headers = {}) => ({body, headers: {"content-type": "text/html; charset=utf-8", ...headers}});

test("a lease needs a signed-in player, the game's origin, JSON and a public page", async () => {
  const {mint} = await setup({}, {verify: async request => (request.headers.get("authorization") === "Bearer token" ? "first-player" : null)});
  const ok = await mint();
  assert.equal(ok.status, 200);
  const {lease, url} = await ok.json();
  assert.match(lease, /^[0-9a-f]{64}$/);
  assert.equal(url, "https://museum.example.org/hall");
  assert.equal((await mint(undefined, {authorization: "Bearer other"})).status, 401);
  assert.equal((await mint(undefined, {origin: "https://evil.example.com"})).status, 403);
  assert.equal((await mint(undefined, {"content-type": "text/plain"})).status, 415);
  for (const bad of ["http://127.0.0.1/", "https://localhost/x", "https://user:pw@museum.example.org/", "https://museum.example.org:8443/",
    "https://page-playfield.allenqhx.chatgpt.site/", "https://playfield.example.net/", "https://museum.example.org/login?token=1"]) {
    assert.ok([400, 403].includes((await mint({url: bad})).status), bad);
  }
});

test("each player holds a bounded number of leases", async () => {
  const {mint} = await setup({});
  const statuses = [];
  for (let i = 0; i < 8; i++) statuses.push((await mint()).status);
  assert.deepEqual(statuses.slice(0, 6), [200, 200, 200, 200, 200, 200]);
  assert.equal(statuses[6], 429);
});

test("proxy targets are public host names only", () => {
  for (const ok of ["https://cdn.example.com/a.js", "http://museum.example.org/?sig=abc"]) assert.ok(proxyTarget(ok, "playfield.example.net"));
  for (const bad of ["https://10.0.0.1/", "https://[::1]/", "https://localhost/", "https://printer.local/", "https://a.internal/",
    "file:///etc/passwd", "https://x.chatgpt.site/", "https://playfield.example.net/", "https://sub.playfield.example.net/", "https://example.com:444/"]) {
    assert.throws(() => proxyTarget(bad, "playfield.example.net"), undefined, bad);
  }
});

test("live pages need a valid lease and always run sandboxed, with the agent only in the importer's frame", async () => {
  let clock = Date.now();
  const {proxy, mint, web} = await setup({
    "https://museum.example.org/hall": html('<html><head><meta http-equiv="refresh" content="0;url=/x"><base href="/hall/"><link rel="stylesheet" href="/s.css" integrity="sha256-x"></head><body><img src="/a.jpg" srcset="/a.jpg 1x, /b.jpg 2x" loading="lazy"><a href="next">n</a><a href="https://elsewhere.example.com/page">away</a><div style="background:url(/bg.png)"></div><script src="https://cdn.example.com/x.js"></script><link rel="stylesheet" crossorigin="anonymous" href="https://static.example.com/site.css"><link rel="icon" href="https://static.example.com/fav.png"></body></html>',
      {"set-cookie": "id=1", "content-security-policy": "default-src 'self'", "x-frame-options": "DENY"}),
    "https://museum.example.org/s.css": {body: "a{background:url(/i.png)}@import '/t.css';", headers: {"content-type": "text/css"}},
    "https://museum.example.org/icon.svg": {body: "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>", headers: {"content-type": "image/svg+xml"}},
    "https://museum.example.org/movie.mp4": {body: new Uint8Array(10), headers: {"content-type": "video/mp4"}},
  }, {now: () => clock});
  const {lease} = await (await mint()).json();
  const path = `/p/${lease}/https/museum.example.org`;
  const get = (p, headers = {}) => proxy.handle(new Request(GAME + p, {headers}));

  assert.equal((await get(`/p/${"0".repeat(64)}/https/museum.example.org/hall`)).status, 403);
  const framed = await get(path + "/hall", {"sec-fetch-dest": "iframe", accept: "text/html"});
  assert.equal(framed.status, 200);
  assert.match(framed.headers.get("content-security-policy"), /^sandbox allow-scripts;/);
  assert.equal(framed.headers.get("set-cookie"), null);
  assert.equal(framed.headers.get("x-frame-options"), null);
  const body = await framed.text();
  assert.ok(body.includes(`<script src="${GAME}${agentPath}"></script>`));
  assert.ok(!/http-equiv="refresh"/.test(body));
  assert.ok(body.includes(`href="${path}/hall/"`));
  assert.ok(body.includes(`src="${path}/a.jpg"`) && body.includes(`${path}/b.jpg 2x`));
  assert.ok(body.includes(`href="${path}/s.css"`) && !body.includes("integrity"));
  assert.ok(body.includes(`url(&quot;${path}/bg.png&quot;)`) || body.includes(`url("${path}/bg.png")`));
  // Scripts and stylesheets on other hosts (a static CDN) are routed through the
  // proxy too, so their CORS checks pass from the sandbox; ordinary links are not.
  assert.ok(body.includes(`src="/p/${lease}/https/cdn.example.com/x.js"`));
  assert.ok(body.includes(`href="/p/${lease}/https/static.example.com/site.css"`));
  assert.ok(body.includes('href="https://static.example.com/fav.png"'));
  assert.ok(body.includes('href="https://elsewhere.example.com/page"'));
  assert.ok(!body.includes('loading="lazy"'));
  // The upstream request never carries the player's credentials.
  const upstream = web.calls.find(c => c.url === "https://museum.example.org/hall");
  assert.equal(new Headers(upstream.init.headers).get("authorization"), null);
  assert.equal(new Headers(upstream.init.headers).get("cookie"), null);

  const fetched = await (await get(path + "/hall", {"sec-fetch-dest": "empty", accept: "*/*"})).text();
  assert.ok(!fetched.includes(agentPath));
  const css = await get(path + "/s.css");
  assert.equal(await css.text(), `a{background:url("${path}/i.png")}@import "${path}/t.css";`);
  const svg = await get(path + "/icon.svg");
  assert.match(svg.headers.get("content-security-policy"), /^sandbox allow-scripts;/);
  assert.equal(svg.headers.get("x-content-type-options"), "nosniff");
  // The page's own player gets no film; the game's single fetch for a frame does.
  assert.equal((await get(path + "/movie.mp4", {"sec-fetch-dest": "video"})).status, 204);
  assert.equal((await get(path + "/movie.mp4", {"sec-fetch-dest": "empty", range: "bytes=0-"})).status, 204);
  assert.equal((await get(path + "/movie.mp4", {"sec-fetch-dest": "empty"})).status, 200);

  clock += 5 * 60_000;
  forgetPageLeases();
  assert.equal((await get(path + "/hall")).status, 403);
});

test("redirects stay inside the proxy and cannot reach a private address", async () => {
  const {proxy, mint} = await setup({
    "https://museum.example.org/old": {status: 301, body: null, headers: {location: "/new?x=1"}},
    "https://museum.example.org/away": {status: 302, body: null, headers: {location: "http://169.254.169.254/latest"}},
  });
  const {lease} = await (await mint()).json();
  const moved = await proxy.handle(new Request(`${GAME}/p/${lease}/https/museum.example.org/old`));
  assert.equal(moved.status, 301);
  assert.equal(moved.headers.get("location"), `${GAME}/p/${lease}/https/museum.example.org/new?x=1`);
  assert.equal((await proxy.handle(new Request(`${GAME}/p/${lease}/https/museum.example.org/away`))).status, 403);
});

test("the static copy has no scripts, keeps its stylesheets readable and runs in a script-free sandbox", async () => {
  const {proxy, mint} = await setup({
    "https://museum.example.org/hall": html('<!doctype html><html><head><title>Hall</title><meta http-equiv="refresh" content="1"><link rel="stylesheet" href="s.css"><link rel="stylesheet" href="/w/load.php?lang=en&amp;modules=site.styles&#38;x=1"><style>@import url(/t.css); a>b{color:red}</style><script>alert(1)</script></head><body onload="alert(2)"><img data-src="/real.jpg" src="/blank.gif"><iframe src="https://ads.example.com/"></iframe></body></html>'),
  });
  const {lease} = await (await mint()).json();
  const response = await proxy.handle(new Request(`${GAME}/api/page?lease=${lease}&url=${encodeURIComponent("https://museum.example.org/hall")}`));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-security-policy"), /sandbox allow-same-origin; script-src 'none'/);
  assert.equal(response.headers.get("x-final-url"), "https://museum.example.org/hall");
  const text = await response.text();
  assert.ok(text.includes('<base href="https://museum.example.org/hall">'));
  assert.ok(!text.includes("<script") && !text.includes("refresh"));
  assert.ok(text.includes(`/api/asset?lease=${lease}&url=${encodeURIComponent("https://museum.example.org/s.css")}`));
  assert.ok(text.includes(`@import url("${GAME}/api/asset?lease=${lease}&url=${encodeURIComponent("https://museum.example.org/t.css")}")`));
  assert.ok(text.includes(`url=${encodeURIComponent("https://museum.example.org/w/load.php?lang=en&modules=site.styles&x=1")}`));
  assert.ok(text.includes("a>b{color:red}"));
  assert.ok(text.includes('src="/real.jpg"'));
  assert.ok(!text.includes("ads.example.com"));
  assert.equal((await proxy.handle(new Request(`${GAME}/api/page?lease=${"f".repeat(64)}&url=x`))).status, 403);
});

test("a root-relative request from the sandboxed page reaches the site it is reading", async () => {
  const {proxy, mint} = await setup({
    "https://museum.example.org/hall": html("<p>hall</p>"),
    "https://museum.example.org/img/a.jpg": {body: "jpeg", headers: {"content-type": "image/jpeg"}},
  });
  const {lease} = await (await mint()).json();
  const headers = {"cf-connecting-ip": "203.0.113.9", "user-agent": "Chrome"};
  const request = (path, extra = {}) => new Request(GAME + path, {headers: {...headers, ...extra}});
  assert.equal(await proxy.recentRequest(request("/img/a.jpg", {"sec-fetch-site": "cross-site"}), new URL(GAME + "/img/a.jpg")), null);
  await proxy.handle(request(`/p/${lease}/https/museum.example.org/hall`, {"sec-fetch-dest": "iframe"}));
  assert.equal(await proxy.recentRequest(request("/img/a.jpg"), new URL(GAME + "/img/a.jpg")), null, "same-origin requests are the game's own");
  const routed = await proxy.recentRequest(request("/img/a.jpg", {"sec-fetch-site": "cross-site"}), new URL(GAME + "/img/a.jpg"));
  assert.equal(await routed.text(), "jpeg");
  const other = await proxy.recentRequest(new Request(GAME + "/img/a.jpg", {headers: {"cf-connecting-ip": "198.51.100.1", "sec-fetch-site": "cross-site"}}), new URL(GAME + "/img/a.jpg"));
  assert.equal(other, null);
});

test("attribute values lose their character references before they are read as URLs", () => {
  assert.equal(attrText("a?x=1&amp;y=2&#38;z=3&#x26;w"), "a?x=1&y=2&z=3&w");
  assert.equal(attrText("a?copy=1&lang=en"), "a?copy=1&lang=en");
  assert.equal(attrText("&quot;x&quot; &unknown; &#0; &#xD800;"), '"x" &unknown; &#0; &#xD800;');
  assert.equal(attrText(null), null);
});

test("the page's own request headers reach its API; no cookie or credential ever does", async () => {
  const {proxy, mint, web} = await setup({
    "https://museum.example.org/api/shelf": {body: '{"ok":true}', headers: {"content-type": "application/json", "set-cookie": "sess=2; Path=/; HttpOnly"}},
  });
  const {lease} = await (await mint()).json();
  const res = await proxy.handle(new Request(`${GAME}/p/${lease}/https/museum.example.org/api/shelf`, {headers: {
    origin: "null", "sec-fetch-dest": "empty", "sec-fetch-mode": "cors",
    "x-csrftoken": "k3y9", "x-requested-with": "XMLHttpRequest", accept: "application/json",
    cookie: "player=secret", authorization: "Bearer player-token", "x-playfield-cookie": "csrftoken=k3y9",
  }}));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("set-cookie"), null);
  const sent = new Headers(web.calls.find(c => c.url === "https://museum.example.org/api/shelf").init.headers);
  assert.equal(sent.get("x-csrftoken"), "k3y9");
  assert.equal(sent.get("x-requested-with"), "XMLHttpRequest");
  assert.equal(sent.get("cookie"), null);
  assert.equal(sent.get("authorization"), null);
  assert.equal(sent.get("origin"), "https://museum.example.org");
  assert.equal(sent.get("sec-fetch-mode"), null);
  assert.equal(sent.get("x-playfield-cookie"), null);
});
