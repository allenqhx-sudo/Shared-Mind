import { SCRIPT_DEMO_URL } from "../src/script-demo.mjs";
import { readError } from "./reader-limit.mjs";

const sourcePath = new URL(SCRIPT_DEMO_URL).pathname;
const lineupURL = new URL("lineup.json", SCRIPT_DEMO_URL);
const lineup = JSON.stringify([
  { name: "Laser Choir", time: "9:00 PM", room: "Pulse hall" },
  { name: "Moon Relay", time: "10:30 PM", room: "Roof deck" },
  { name: "Soft Signal", time: "Midnight", room: "Tape room" }
]);

// Both the public edition and the map importer use this exact source.
const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Night Arcade — Friday program</title>
<style>
* { box-sizing: border-box }
html, body { margin: 0; background: #201b32; color: #fff0d8; font: 17px/1.4 Arial, sans-serif }
main { max-width: 1120px; margin: 0 auto; padding: 26px 5% 36px }
header, footer { border-top: 2px solid #ffd893; padding-top: 12px; display: flex; justify-content: space-between; gap: 12px }
.meta { margin: 0; color: #ffd893; letter-spacing: .09em; text-transform: uppercase; font: bold 13px/1.45 monospace }
h1, h2, h3, p { margin: 0 }
h1, h2, h3 { font-family: Arial Black, Arial, sans-serif; font-weight: 900 }
h1 { margin: 24px 0 10px; font-size: clamp(54px,10.7vw,126px); letter-spacing: -.075em; line-height: .94; text-transform: uppercase }
.subtitle { max-width: 550px; font: 21px/1.35 Georgia, serif; color: #e8d8ef; }
.program { margin-top: 28px; border-top: 2px solid #b1a4cb; }
.program h2, .late h2 { margin-top: 9px; font-size: 24px; letter-spacing: -.035em }
.board { position: relative; height: 350px; margin-top: 6px;
  background: repeating-linear-gradient(0deg,transparent 0,transparent 30px,#3b3451 30px,#3b3451 31px) }
.door, .act { position: absolute; padding: 10px 14px 12px; border: 2px solid #211c33; box-shadow: 5px 5px 0 #100e19; color: #211c33 }
.door { background: #ffe6b7; width: 20%; left: 2%; top: 102px; }
.door p, .act p { font: bold 12px/1.4 monospace; text-transform: uppercase; letter-spacing: .045em; }
.door h3, .act h3 { font-size: clamp(19px,2.5vw,33px); line-height: 1.06; letter-spacing: -.05em; }
.act { width: 29%; }
.act-0 { top: 16px; left: 69%; background: #e2fc70; }
.act-1 { top: 142px; left: 40%; background: #ff917e; }
.act-2 { top: 268px; left: 3%; background: #c4adff; }
.late { border-top: 2px solid #b1a4cb; padding: 6px 0 27px; }
.rooms { display: flex; align-items: flex-start; gap: 5%; margin: 19px 0 12px; }
.room { width: 30%; padding-top: 8px; border-top: 5px solid #a597c3; }
.room:nth-child(2) { margin-top: 42px; }
.room:nth-child(3) { margin-top: 84px; }
.room h3 { font-size: 20px; margin-bottom: 5px; }
.room p { font: 16px/1.4 Georgia, serif; color: #e2d7e7; }
@media(max-width:600px) {
  main { padding-inline: 4%; }
  .door, .act { padding: 7px; }
  .door { width: 30%; }
  .room p { font-size: 14px; }
}
</style>
</head>
<body>
<main>
<header><p class="meta">Voltage Club</p><p class="meta">Friday · 8 PM – 2 AM</p></header>
<h1>Night Arcade</h1>
<p class="subtitle">A night of live electronics, cabinet games and late sets across three rooms.</p>
<section class="program">
<h2>Tonight’s lineup</h2>
<div class="board" id="lineup">
<article class="door"><p>Doors open</p><h3>8:00 PM</h3></article>
</div>
</section>
<section class="late">
<h2>Inside the club</h2>
<div class="rooms">
<article class="room"><h3>Pulse hall</h3><p>Live electronics on the main floor, under the old cinema lights.</p></article>
<article class="room"><h3>Roof deck</h3><p>Open-air sets above the arcade, up the west stairs.</p></article>
<article class="room"><h3>Tape room</h3><p>Cabinet games and cassette sessions behind the velvet curtain.</p></article>
</div>
</section>
<footer><p class="meta">Voltage Club</p><p class="meta">Last set · 1:30 AM</p></footer>
</main>
<script>
const request = new XMLHttpRequest();
request.open("GET", "/editions/night-arcade/lineup.json");
request.onload = function () {
  if (request.status !== 200) return;
  const acts = JSON.parse(request.responseText);
  const board = document.getElementById("lineup");
  acts.forEach(function (act, index) {
    const card = document.createElement("article");
    card.className = "act act-" + index;
    const slot = document.createElement("p");
    slot.textContent = act.time + " / " + act.room;
    const name = document.createElement("h3");
    name.textContent = act.name;
    card.appendChild(slot);
    card.appendChild(name);
    board.appendChild(card);
  });
};
request.send();
</script>
</body></html>`;

export function scriptDemoResponse(request, path) {
  if (path !== sourcePath && path !== lineupURL.pathname) return null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const html = path === sourcePath;
  const headers = {
    "Content-Type": html ? "text/html; charset=utf-8" : "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-cache",
  };
  if (html) headers["Content-Security-Policy"] = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'";
  return new Response(request.method === "HEAD" ? null : html ? page : lineup, { headers });
}

// This reader can return exactly two bundled strings. It has no network transport.
export function scriptDemoReader(source, signal) {
  if (String(source) !== SCRIPT_DEMO_URL) return null;
  let pageRead = false;
  let lineupDeclared = false;
  return {
    declare(href, kind) {
      if (!pageRead || kind !== "json" || String(href) !== lineupURL.href) return false;
      lineupDeclared = true;
      return true;
    },
    async read(href, kind) {
      signal?.throwIfAborted();
      if (!pageRead && kind === "html" && String(href) === SCRIPT_DEMO_URL) {
        pageRead = true;
        return { url: SCRIPT_DEMO_URL, text: page, browserScriptsAllowed: true };
      }
      if (lineupDeclared && kind === "json" && String(href) === lineupURL.href) {
        return { url: lineupURL.href, text: lineup };
      }
      throw readError(403, "source_denied", "This resource is outside the bundled edition.");
    },
  };
}
