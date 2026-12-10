import test from "node:test";
import assert from "node:assert/strict";
import {assistSteps,comfortable,drop,TOP_BAND} from "./assist-steps.mjs";

const climbable = tiles => {
  const all = [...tiles, ...assistSteps(tiles)], top = Math.min(...tiles.map(t => t.y));
  const up = new Set(all.filter(t => t.y <= top + TOP_BAND));
  for (let more = true; more;) { more = false; for (const a of all) if (!up.has(a) && all.some(b => up.has(b) && (comfortable(a, b) || drop(a, b)))) { up.add(a); more = true; } }
  return all.every(t => up.has(t));
};

test("a page of easy climbs gets no extra steps", () => {
  const tiles = Array.from({length: 10}, (_, i) => ({id: "web-" + i, x: 100 + (i % 2) * 150, y: 100 + i * 120, w: 200, h: 24}));
  assert.deepEqual(assistSteps(tiles), []);
});

test("a ledge far below everything gets steps back up, and every ledge can climb out", () => {
  const tiles = [{id: "web-1", x: 0, y: 100, w: 300, h: 24}, {id: "web-2", x: 400, y: 900, w: 200, h: 24}, {id: "web-3", x: 700, y: 1500, w: 150, h: 24}];
  const steps = assistSteps(tiles);
  assert.ok(steps.length >= 4);
  assert.ok(steps.every(s => /^assist-\d+$/.test(s.id) && s.w > 0 && s.h > 0));
  assert.ok(climbable(tiles));
  // worked out from the tiles alone: the same steps every time
  assert.deepEqual(assistSteps(tiles.map(t => ({...t}))), steps);
});

test("tall stacks of near-limit climbs get a step between each pair", () => {
  const tiles = Array.from({length: 6}, (_, i) => ({id: "web-" + i, x: 800, y: 100 + i * 200, w: 120, h: 24}));
  const steps = assistSteps(tiles);
  assert.ok(steps.length >= 3 && steps.length <= 6, String(steps.length));
  assert.ok(climbable(tiles));
});
