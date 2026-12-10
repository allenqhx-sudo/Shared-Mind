import test from "node:test";
import assert from "node:assert/strict";
import {serialToMap,roomFontName} from "./daw-scene.mjs";
import {checkedMap} from "./firebase-room.mjs";
import {joinRoom,decode} from "../game/room.mjs";

const ink = (a, rgb) => ((a << 24) | rgb) >>> 0;
const style = (over = {}) => ({tag: "p", heading: false, family: '"Inter Display", Helvetica, sans-serif', weight: 400, italic: false, size: 16,
  spacing: 0, shadow: null, rtl: false, under: ink(255, 0xffffff), color: ink(255, 0x222222), underline: false, ...over});

// Lay out a word list as the extractor would report it: one glyph per grapheme.
function line(words, {x = 40, y = 100, w = 10, h = 20, s = 0, t = 0, z = 0, n = 5, gap = 5}) {
  const out = [];
  let at = x;
  words.forEach((word, wi) => {
    [...word].forEach((ch, ci) => {
      out.push({ch, x: at, y, w, h, base: y + 15, size: 16, color: ink(255, 0x222222), underline: false, strike: false, s, t, sp: wi > 0 && ci === 0, z, n});
      at += w;
    });
    at += gap;
  });
  return out;
}

const serial = () => ({
  url: "https://museum.example.org/hall", title: "  The   Hall ", width: 1100, height: 900, docHeight: 3000, contentWidth: 1100,
  base: ink(255, 0xf6f1e7),
  styles: [style({tag: "h1", heading: true, size: 32, weight: 700}), style(), style({rtl: true, family: "Tahoma"})],
  glyphs: [
    ...line(["Moonrise", "Gallery"], {y: 60, w: 18, h: 36, s: 0, t: 0, n: 3.5}),
    ...line(["Open", "every", "evening."], {y: 140, s: 1, t: 1, n: 4.5}),
    ...line(["until", "the", "last", "train."], {y: 162, s: 1, t: 1, n: 4.5}),
    ...line(["مرحبا"], {y: 200, s: 2, t: 2, n: 4.5}).map((g, i) => ({...g, x: 400 - i * 10})),
  ],
  paints: [
    {k: "box", tag: "header", x: 0, y: 0, w: 1100, h: 120, bg: ink(255, 0x1b2a4a), layers: [], border: null, shadows: [], opacity: 1, clip: null, radius: [0, 0, 0, 0], under: ink(255, 0xf6f1e7), z: 0, n: 1},
    {k: "box", tag: "aside", x: 30, y: 130, w: 500, h: 60, bg: ink(46, 0xff917e), layers: [{kind: "grad", type: "linear", repeating: false, angle: Math.PI / 2,
      stops: [{color: ink(255, 0xff0066), pos: 0, px: null}, {color: ink(128, 0x4488ff), pos: null, px: null}, {color: ink(255, 0x000000), pos: 1, px: null}]}],
    border: {w: [0, 0, 0, 6], c: [0, 0, 0, ink(255, 0xff917e)], s: ["solid", "solid", "solid", "solid"]},
    shadows: [{color: ink(90, 0), x: 0, y: 6, blur: 0, spread: 0}], opacity: 1, clip: {x: 0, y: 0, w: 300, h: 900}, radius: [12, 12, 12, 12], under: ink(255, 0xf6f1e7), control: "button", z: 0, n: 4},
    {k: "image", tag: "img", x: 600, y: 300, w: 240, h: 160, src: "https://playfield.example.net/p/" + "a".repeat(64) + "/https/elsewhere.example.org/photo.jpg", dx: 600, dy: 300, dw: 240, dh: 160,
      radius: [8, 8, 8, 8], opacity: 1, clip: null, feature: true, alt: "Earthrise", under: ink(255, 0xffffff), z: 0, n: 6},
    {k: "box", tag: "section", x: 0, y: 5000, w: 100, h: 100, bg: ink(255, 0), layers: [], border: null, shadows: [], opacity: 1, clip: null, radius: [0, 0, 0, 0], z: 0, n: 7},
    {k: "box", tag: "div", x: 50, y: 600, w: 100, h: 50, bg: ink(255, 0xabcdef), layers: [], border: null, shadows: [], opacity: 1, clip: null, radius: [0, 0, 0, 0], z: 5, n: 0},
  ],
  fontFaces: [], fonts: [],
});

test("an extracted page becomes a valid, shareable room with every glyph in place", async t => {
  const requested = [];
  t.mock.method(globalThis, "fetch", async url => { requested.push(String(url)); return new Response("gone", {status: 410}); });
  const {map, partial} = await serialToMap(serial(), {source: "https://museum.example.org/hall", origin: "https://playfield.example.net",
    lease: "a".repeat(64), viewportWidth: 1100});
  checkedMap(map);
  assert.equal(partial, true, "the page continues below the captured height");
  assert.equal(map.title, "The Hall");
  const room = joinRoom(null, "host", "#577799", "A", 100, map);
  assert.ok(decode(room, 200, map));

  const texts = map.scene.nodes.filter(n => n.kind === "text");
  const title = texts.find(n => n.text === "Moonrise Gallery");
  assert.ok(title, texts.map(t => t.text).join("|"));
  assert.equal(title.tag, "h1");
  assert.equal(title.glyphs.length, 3 * title.text.length);
  title.glyphs.forEach((v, i) => { if (i % 3 === 0) assert.equal(v, i / 3 + 1); });
  // The space takes the gap between the two words.
  assert.deepEqual(title.glyphs.slice(24, 27), [9, 144, 149]);
  assert.equal(title.baseline, 15);
  assert.equal(title.family, "Helvetica");
  assert.deepEqual(title.fontStack, ["Inter Display", "Helvetica", "sans-serif"]);
  assert.ok(map.tiles.length >= 3, "boxes and headings offer platforms");
  // One text node over two lines is two runs.
  assert.deepEqual(texts.filter(n => n.tag === "p" && !n.dir).map(n => n.text), ["Open every evening.", "until the last train."]);
  const rtl = texts.find(n => n.dir === "rtl");
  assert.equal(rtl.text, "مرحبا");
  assert.equal(rtl.family, "Tahoma");

  const aside = map.scene.nodes.find(n => n.tag === "aside");
  assert.equal(aside.ink.length, 9, "translucent fill keeps its alpha");
  assert.equal(aside.bg, "#f8e0d4", "the fill composited over what lies beneath");
  assert.deepEqual(aside.gradient.stops.map(s => s[0]), [0, 50, 100]);
  assert.equal(aside.gradient.angle, 90);
  assert.deepEqual(aside.border, [null, null, null, [6, "#ff917e"]]);
  assert.deepEqual(aside.clip, [0, 230, 0, 0], "an ancestor's overflow cuts the box");
  assert.equal(aside.radius, 12);
  assert.equal(aside.control, "button");
  assert.deepEqual(aside.shadows[0], [0, 6, 0, 0, "#0000005a", false]);
  // A picture that could not be read keeps its place and still supports feet.
  const photo = map.scene.nodes.find(n => n.tag === "img");
  assert.equal(photo.kind, "box");
  assert.equal(photo.alt, "Earthrise");
  // Boxes follow the page's stacking: the z-index 5 box paints last of them (text then lies above all).
  assert.equal(map.scene.nodes.findLast(n => n.kind !== "text").bg, "#abcdef");
  assert.equal(map.scene.background, "#f6f1e7");
  assert.deepEqual(requested, ["https://playfield.example.net/p/" + "a".repeat(64) + "/https/elsewhere.example.org/photo.jpg"]);
});

test("a wider host window scales the page to the room's 1100 units", async () => {
  const wide = serial();
  wide.width = 1650;
  wide.glyphs = wide.glyphs.map(g => ({...g, x: g.x * 1.5, w: g.w * 1.5}));
  const {map} = await serialToMap(wide, {source: "https://museum.example.org/hall", origin: "https://playfield.example.net", lease: "a".repeat(64), viewportWidth: 1650});
  checkedMap(map);
  const title = map.scene.nodes.find(n => n.text === "Moonrise Gallery");
  assert.ok(Math.abs(title.x - 40) < 0.01 && Math.abs(title.w - 15 * 18 - 5) < 0.5);
});

test("untrusted values from the page cannot break the room", async () => {
  const bad = serial();
  bad.paints.push({k: "image", tag: "img", x: 1, y: 1, w: 10, h: 10, src: "https://playfield.example.net/api/page-lease", dx: 1, dy: 1, dw: 10, dh: 10, feature: true, z: 0, n: 9});
  bad.paints.push({k: "box", tag: "script", x: NaN, y: 1, w: 10, h: 10, bg: 1, z: 0, n: 10});
  bad.paints.push({k: "box", tag: "<b>", x: 10, y: 10, w: 10, h: 10, bg: "red", shadows: [{x: 1e9, y: -1e9, blur: -5, spread: 0, color: "x"}], z: "a", n: 11});
  bad.glyphs.push({ch: "x".repeat(400), x: 1, y: 1, w: 1, h: 1, s: 1, t: 9}, {ch: "y", x: 1, y: 1, w: 1, h: 1, s: 99, t: 10});
  bad.styles.push(null);
  const {map} = await serialToMap(bad, {source: "https://museum.example.org/hall", origin: "https://playfield.example.net", lease: "a".repeat(64), viewportWidth: 1100});
  checkedMap(map);
  assert.ok(!map.scene.nodes.some(n => n.text?.includes("x".repeat(20))));
  assert.equal(map.scene.images.length, 0);
});

test("room font names keep only the characters rooms accept", () => {
  assert.equal(roomFontName("__Inter_d65c78"), "-Inter-d65c78");
  assert.equal(roomFontName("Font Awesome 6 Free"), "Font Awesome 6 Free");
  assert.equal(roomFontName("  "), null);
});

test("a node the room rejects is left out instead of failing the import", async () => {
  const {repairMap} = await import("./daw-import.mjs");
  const {map} = await serialToMap(serial(), {source: "https://museum.example.org/hall", origin: "https://playfield.example.net", lease: "a".repeat(64), viewportWidth: 1100});
  const broken = structuredClone(map);
  broken.scene.nodes.push({kind: "box", tag: "div", x: 1, y: 1, w: 10, h: 10, gradient: {angle: 90, stops: [[NaN, "#000000"], [100, "#ffffff"]]}});
  const {map: repaired, dropped} = await repairMap(broken);
  checkedMap(repaired);
  assert.equal(dropped.length, 1);
  assert.equal(repaired.scene.nodes.length, map.scene.nodes.length);
  assert.equal((await repairMap(map)).dropped.length, 0);
});

test("text is drawn above every box and picture, as in Destroy Any Website", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response("gone", {status: 410}));
  const page = serial();
  // a sticky panel whose background the page stacks above its own label
  page.paints.push({k: "box", tag: "aside", x: 30, y: 120, w: 600, h: 120, bg: ink(255, 0xffffff), layers: [], border: null, shadows: [], opacity: 1, clip: null, radius: [0, 0, 0, 0], z: 9, n: 9});
  const {map} = await serialToMap(page, {source: "https://museum.example.org/hall", origin: "https://playfield.example.net", lease: "a".repeat(64), viewportWidth: 1100});
  const nodes = map.scene.nodes;
  const panel = nodes.findIndex(n => n.kind === "box" && n.tag === "aside" && n.bg === "#ffffff");
  const label = nodes.findIndex(n => n.kind === "text" && n.text === "Open every evening.");
  assert.ok(panel >= 0 && label > panel, `panel ${panel}, label ${label}`);
  const lastPaint = nodes.findLastIndex(n => n.kind !== "text"), firstText = nodes.findIndex(n => n.kind === "text");
  assert.ok(lastPaint < firstText);
});

test("a page's meta viewport width never squeezes a desktop window (Destroy's rule)", async () => {
  const {widthFor} = await import("./daw-import.mjs");
  assert.equal(widthFor(1120, {layoutW: 1440}), null, "Wikipedia's width=1120 keeps a 1440 window");
  assert.equal(widthFor(1600, {layoutW: 1440}), null);
  assert.deepEqual(widthFor(1280, {layoutW: 900}), {layoutW: 1024});
  assert.deepEqual(widthFor(980, {layoutW: 900}), {layoutW: 980});
  assert.equal(widthFor(800, {layoutW: 900}), null);
});

test("pages are read up to Destroy's featured-site budget, between 2600 and 8000 px", async () => {
  const {captureHeight, MAX_CAPTURE_HEIGHT} = await import("./daw-import.mjs");
  assert.equal(MAX_CAPTURE_HEIGHT, 8000);
  assert.equal(captureHeight(1440, 2), 8000, "a 1440 px Retina window: the budget is 12133, capped at 8000");
  assert.equal(captureHeight(1920, 2), 8000);
  assert.equal(captureHeight(1100, 1), 8000);
  assert.ok(captureHeight(1100, 3) >= 2600 && captureHeight(1100, 3) < 8000);
  for (const w of [1100, 1280, 1440, 1680, 1920]) for (const d of [1, 2, 3]) {
    const h = captureHeight(w, d);
    assert.ok(h >= 2600 && h <= 8000, `${w}@${d}x -> ${h}`);
  }
});

test("a long page keeps its full captured height in the room", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response("gone", {status: 410}));
  const page = serial();
  page.height = 7800; page.docHeight = 7800;
  page.glyphs.push(...line(["Deep", "below"], {y: 7500, s: 1, t: 9, n: 6}));
  const {map, partial} = await serialToMap(page, {source: "https://museum.example.org/hall", origin: "https://playfield.example.net", lease: "a".repeat(64), viewportWidth: 1100});
  checkedMap(map);
  assert.equal(partial, false);
  assert.ok(map.scene.nodes.some(n => n.kind === "text" && n.text === "Deep below"));
  assert.ok(map.scene.height >= 7800);
});
