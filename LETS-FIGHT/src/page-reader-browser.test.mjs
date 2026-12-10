import test from "node:test";
import assert from "node:assert/strict";
import {chrome,openReader} from "../test/page-reader-browser.mjs";
import {SITE,hasFont} from "../test/page-reader-fixture.mjs";
import {EDITION_URL} from "./default-edition.mjs";
import {SCRIPT_DEMO_URL} from "./script-demo.mjs";

// The whole reader in a real Chrome: the game page, the Worker's page proxy,
// the agent inside the sandboxed frame, and the room scene it produces.
const skip = chrome ? false : "Set PLAYFIELD_TEST_CHROME to run the page reader in a browser";
const texts = map => map.scene.nodes.filter(n => n.kind === "text").map(n => n.text).join(" | ");

test("websites, the game's editions and local files become rooms in a real browser", {skip, timeout: 240000}, async t => {
  const reader = await openReader();
  t.after(() => reader.browser.close());
  // a cookie the player has on the game's own domain
  await reader.page.context().addCookies([{name: "player", value: "secret", url: "https://playfield.example.net"}]);
  const read = url => reader.page.evaluate(u => window.readerTest.url(u), url);

  // A client-routed app that loads data, pictures, a web font and a CDN script.
  const spa = await read(SITE + "/gallery/moon");
  assert.deepEqual(spa.phases, ["reading", "running", "layout"]);
  assert.equal(spa.scriptsRan, true);
  assert.match(texts(spa.map), /Moonrise Gallery \| Photographs and stones from six landings\./);
  assert.match(texts(spa.map), /Loaded from the CDN/);
  assert.doesNotMatch(texts(spa.map), /Loading…|Not found/);
  assert.equal(spa.map.scene.images.length, 3);
  assert.ok(spa.map.scene.nodes.filter(n => n.kind === "image").length >= 5);
  // Pictures keep two source pixels per CSS pixel (sharp on 2x screens): the
  // cards are 240x160 CSS px cut from 1280 px squares, so at least 480 px each.
  const sizes = await reader.page.evaluate(images => Promise.all(images.map(async d => {
    const bitmap = await createImageBitmap(await (await fetch(d)).blob());
    return bitmap.width;
  })), spa.map.scene.images);
  for (const width of sizes) assert.ok(width >= 470, "stored picture is " + width + " px wide");
  if (hasFont) assert.equal(spa.map.scene.fonts?.[0]?.family, "Museum Serif");
  assert.ok(spa.map.tiles.length >= 4);

  // Streamed server rendering whose scripts never run.
  const stream = await read(SITE + "/stream");
  assert.match(texts(stream.map), /Rocks from the Moon/);
  assert.doesNotMatch(texts(stream.map), /Loading exhibits/);

  // Scripts that wipe the page: the static copy is richer and wins.
  const thin = await read(SITE + "/thin");
  assert.equal(thin.fallback, true);
  assert.equal(thin.map.scene.nodes.filter(n => n.kind === "text").length, 40);

  // The game's own pages are read from the game's origin.
  const edition = await read(EDITION_URL);
  assert.equal(edition.map.source, EDITION_URL);
  assert.equal(edition.map.scene.images.length, 3);
  const night = await read(SCRIPT_DEMO_URL);
  assert.match(texts(night.map), /Laser Choir.*Moon Relay.*Soft Signal/);

  // A local file is laid out offline, with its private values removed.
  const local = await reader.page.evaluate(() => window.readerTest.file("saved.html",
    '<!doctype html><title>Saved</title><h1>My saved notes</h1><p>Written offline.</p><input value="secret value"><p style="position:absolute;clip:rect(0 0 0 0)">hidden text</p><img src="https://tracker.example.com/p.gif">'));
  assert.equal(local.map.title, "My saved notes");
  assert.doesNotMatch(texts(local.map), /secret|hidden/);

  // The websites never saw a cookie (the player's or their own) or credentials.
  for (const call of reader.game.upstream) {
    assert.equal(call.headers.cookie, undefined);
    assert.equal(call.headers.authorization, undefined);
  }
  assert.ok(!reader.log.some(line => /tracker\.example\.com/.test(line) && !/Content Security Policy/.test(line)));
});

test("the live reader finishes when the browser never paints its hidden frame", {skip, timeout: 120000}, async t => {
  const reader = await openReader({stallFrames: true});
  t.after(() => reader.browser.close());
  const spa = await reader.page.evaluate(u => window.readerTest.url(u), SITE + "/gallery/moon");
  assert.equal(spa.scriptsRan, true);
  assert.equal(spa.fallback, false);
  assert.match(texts(spa.map), /Moonrise Gallery/);
});

test("scroll-in sections, floating labels, poster-less videos and page-long backgrounds", {skip, timeout: 120000}, async t => {
  const reader = await openReader({stallFrames: true});
  t.after(() => reader.browser.close());
  const page = await reader.page.evaluate(u => window.readerTest.url(u), SITE + "/reveal");
  const all = texts(page.map);
  assert.match(all, /Revealed section/);
  assert.doesNotMatch(all, /Hidden menu entry/);
  assert.match(all, /Enter your email/);
  assert.doesNotMatch(all, /you@domain\.com/);
  assert.deepEqual(page.dropped ?? [], []);
  // the page-long background is cut to the page, not refused
  assert.ok(page.map.scene.nodes.some(n => n.kind === "box" && n.bg === "#f4f1ea" && n.h < 65535));
  // the video shows one of its own frames
  assert.equal(page.map.scene.images.length, 1);
  const shot = page.map.scene.nodes.filter(n => n.kind === "image");
  assert.ok(shot.some(n => n.w > 200 && Math.abs(n.w / n.h - 320 / 192) < 0.02), JSON.stringify(shot));
});


test("a long page is read far below 2600 px, up to the 8000 px budget", {skip, timeout: 120000}, async t => {
  const reader = await openReader();
  t.after(() => reader.browser.close());
  const page = await reader.page.evaluate(u => window.readerTest.url(u), SITE + "/long");
  const all = texts(page.map);
  assert.match(all, /Fourth floor/);
  assert.match(all, /Bottom shelf/);
  assert.doesNotMatch(all, /Under the basement/, "about 9800 px down, past the budget");
  assert.equal(page.partial, true, "the page goes on past 8000 px");
});
