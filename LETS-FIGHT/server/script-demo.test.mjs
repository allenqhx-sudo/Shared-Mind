import assert from "node:assert/strict";
import test from "node:test";
import { SCRIPT_DEMO_URL } from "../src/script-demo.mjs";
import { createWorker } from "./worker.mjs";
import { scriptDemoReader } from "./script-demo.mjs";

const lineupURL = new URL("lineup.json", SCRIPT_DEMO_URL).href;

test("the public Night Arcade page and its import read just the same two bundled assets", async () => {
  const worker = createWorker({}, "/unused");
  const reader = scriptDemoReader(SCRIPT_DEMO_URL);
  for (const other of [lineupURL, SCRIPT_DEMO_URL + "?v=1", new URL("/api/map-page", SCRIPT_DEMO_URL)]) {
    assert.equal(scriptDemoReader(other), null);
  }
  assert.equal(reader.declare(lineupURL, "json"), false);
  const page = await reader.read(SCRIPT_DEMO_URL, "html");
  assert.equal(page.browserScriptsAllowed, true);
  assert.equal(await (await worker.fetch(new Request(SCRIPT_DEMO_URL))).text(), page.text);
  assert.match(page.text, /new XMLHttpRequest\(\)/);
  assert.doesNotMatch(page.text, /Laser Choir/);
  assert.equal(reader.declare(lineupURL, "script"), false);
  assert.equal(reader.declare(lineupURL + "?v=1", "json"), false);
  await assert.rejects(reader.read(lineupURL, "json"), { code: "source_denied" });
  assert.equal(reader.declare(lineupURL, "json"), true);
  const data = await reader.read(lineupURL, "json");
  const served = await worker.fetch(new Request(lineupURL));
  assert.match(served.headers.get("Content-Type"), /^application\/json/);
  assert.deepEqual(await served.json(), JSON.parse(data.text));
  assert.deepEqual(JSON.parse(data.text).map(act => act.name), ["Laser Choir", "Moon Relay", "Soft Signal"]);
  await assert.rejects(reader.read(lineupURL, "html"), { code: "source_denied" });
  for (const url of [SCRIPT_DEMO_URL, lineupURL]) {
    const head = await worker.fetch(new Request(url, { method: "HEAD" }));
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
    const post = await worker.fetch(new Request(url, { method: "POST" }));
    assert.equal(post.status, 405);
  }
});
