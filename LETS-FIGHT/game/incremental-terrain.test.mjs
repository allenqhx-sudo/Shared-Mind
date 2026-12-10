import test from "node:test";
import assert from "node:assert/strict";
import { landingY, terrainLayout } from "./terrain.mjs";

const ledges = () => [
  { id: "article", x: 12.25, y: 80, w: 170.5, h: 14 },
  { id: "next", x: 14, y: 140, w: 150, h: 12 },
];
const floorAt = (layout, x) => landingY(layout, x, 77, 98, 4);

test("appending one blast reuses other platforms and intact columns without mutating the previous frame", () => {
  const tiles = ledges();
  const state = { craters: [{ x: 42, y: 86, r: 23 }] };
  const first = terrainLayout(tiles, state);
  const saved = structuredClone(first);
  const [card, next] = first;
  assert.equal(floorAt(first, 42), Infinity);
  assert.equal(floorAt(first, 90), 80);

  state.craters.push({ x: 90, y: 86, r: 22 });
  const second = terrainLayout(tiles, state);
  const offset = x => Math.floor(x - card.x);
  assert.equal(second[1], next);
  assert.notEqual(second[0], card);
  assert.notEqual(second[0].columns, card.columns);
  for (const x of [16, 40, 130, 180]) {
    assert.equal(second[0].columns[offset(x)], card.columns[offset(x)], "unchanged column at " + x);
  }
  assert.notEqual(second[0].columns[offset(90)], card.columns[offset(90)]);
  assert.equal(floorAt(second, 90), Infinity);
  assert.equal(floorAt(second, 119), 80);
  assert.deepEqual(first, saved);
  assert.equal(floorAt(first, 90), 80);
  assert.equal(terrainLayout(tiles, state), second);

  // A smaller explosion completely inside the open hole changes no collision surface.
  state.craters.push({ x: 90, y: 86, r: 6 });
  assert.equal(terrainLayout(tiles, state), second);
});

test("fractional columns at an article edge agree after crossing a circle, a laser and a sword cut", () => {
  const tiles = ledges();
  const state = { craters: [] };
  const cuts = [
    { x: 175, y: 83.5, r: 16.25 },
    { kind: "line", x: 182.625, x2: 82, y: 86, r: 2.25 },
    { kind: "fan", x: 132.5, y: 91.5, r: 58, a0: -1.95, a1: 0.2 },
  ];
  terrainLayout(tiles, state);
  for (const cut of cuts) {
    state.craters.push(cut);
    const incremental = terrainLayout(tiles, state);
    const cold = terrainLayout(structuredClone(tiles), structuredClone(state));
    assert.deepEqual(incremental, cold);
    assert.equal(incremental[0].columns.length, 171);
    for (const x of [83.25, 130.5, 145.75, 169, 182.5]) {
      assert.equal(landingY(incremental, x, 77, 98, 0.15), landingY(cold, x, 77, 98, 0.15));
    }
  }
  assert.equal(floorAt(terrainLayout(tiles, state), 170), Infinity);
  assert.equal(floorAt(terrainLayout(tiles, state), 38), 80);
});

test("rejoined and rewound rooms restore the right holes even when history length is unchanged", () => {
  const tiles = ledges();
  const left = { x: 42, y: 86, r: 23 }, right = { x: 107, y: 86, r: 21 };
  const old = terrainLayout(tiles, { craters: [left] });
  const replayed = terrainLayout(tiles, { craters: [{ ...left }, right] });
  assert.equal(floorAt(replayed, 42), Infinity);
  assert.equal(floorAt(replayed, 107), Infinity);
  assert.equal(floorAt(old, 107), 80);
  const restored = terrainLayout(tiles, { craters: [right], broken: ["next"] });
  assert.equal(restored.length, 1);
  assert.equal(floorAt(restored, 42), 80);
  assert.equal(floorAt(restored, 107), Infinity);
  const replaced = terrainLayout(tiles, { craters: [{ ...left }], broken: ["next"] });
  assert.equal(floorAt(replaced, 42), Infinity);
  assert.equal(floorAt(replaced, 107), 80);

  const intact = terrainLayout(tiles, { craters: [], broken: [] });
  assert.deepEqual(intact, tiles);
  assert.equal(floorAt(intact, 42), 80);
  assert.equal(floorAt(old, 42), Infinity);
});

