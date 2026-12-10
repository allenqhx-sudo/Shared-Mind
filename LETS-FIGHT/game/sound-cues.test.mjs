import test from "node:test";
import assert from "node:assert/strict";
import {createSoundDirector} from "./sound-cues.mjs";

const me = (o = {}) => ({id: "me", x: 100, y: 100, dy: 0, ground: true, lives: 3, damage: 0, shield: 0, flipSeq: 0, ...o});
const frame = (o = {}) => ({myId: "me", phase: "fight", time: 0, endAt: 0, players: [me()], shots: [], bombs: [], bursts: [], ...o});
const names = cues => cues.map(c => c.name);

test("what is already on screen when you arrive makes no sound", () => {
  const d = createSoundDirector();
  assert.deepEqual(d.update(frame({shots: [{id: 1, owner: "x", x: 0, y: 0}], bursts: [{id: 2, kind: "blast", x: 0, y: 0}]})), []);
});

test("new shots, bombs, hits and blasts each sound once", () => {
  const d = createSoundDirector();
  d.update(frame());
  const f = frame({shots: [{id: 5, owner: "x", x: 120, y: 100}], bombs: [{id: 6, owner: "me", actionSeq: 3, x: 100, y: 100}], bursts: [{id: 7, kind: "ink", x: 110, y: 100}, {id: 8, kind: "blast", x: 2000, y: 100}]});
  assert.deepEqual(names(d.update(f)), ["shoot", "throw", "hit", "blast"]);
  assert.deepEqual(d.update(f), []);
  const far = d.update(frame({shots: [{id: 9, owner: "x", x: 5000, y: 100}]}))[0];
  assert.ok(far.level < 0.2);
});

test("your own predicted shot and the server's copy sound once", () => {
  const d = createSoundDirector();
  d.update(frame());
  assert.deepEqual(names(d.update(frame({shots: [{id: -1, owner: "me", actionSeq: 4, x: 100, y: 90}]}))), ["shoot"]);
  assert.deepEqual(names(d.update(frame({shots: [{id: 40, owner: "me", actionSeq: 4, x: 110, y: 90}]}))), []);
});

test("jumps, double jumps, landings, hurts and the round's beats", () => {
  const d = createSoundDirector();
  d.update(frame());
  assert.deepEqual(names(d.update(frame({players: [me({ground: false, dy: -500})]}))), ["jump"]);
  assert.deepEqual(names(d.update(frame({players: [me({ground: false, dy: -500, flipSeq: 2})]}))), ["doubleJump"]);
  assert.deepEqual(names(d.update(frame({players: [me({ground: true, damage: 1})]}))), ["land", "hurt"]);
  const c = createSoundDirector();
  c.update(frame({phase: "countdown", time: 0, endAt: 3000}));
  assert.deepEqual(names(c.update(frame({phase: "countdown", time: 1000, endAt: 3000}))), ["beep"]);
  assert.deepEqual(names(c.update(frame({phase: "fight"}))), ["go"]);
  assert.deepEqual(names(c.update(frame({phase: "result", winner: "me"}))), ["win"]);
});
