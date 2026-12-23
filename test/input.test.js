import test from "node:test";
import assert from "node:assert/strict";
import { createPads } from "../pads.js";
import { createTiltStream } from "../tilt-stream.js";
import { fakeClock } from "./fakes.js";

function setupPads() {
  const clock = fakeClock();
  const sent = [];
  const pads = createPads({ timers: clock.timers, send: (n, down) => sent.push([n, down]) });
  return { clock, sent, pads };
}

test("held buttons repeat every 100 ms, released ones are silent", async () => {
  const { clock, sent, pads } = setupPads();
  pads.press(1, 10);
  pads.press(2, 11);
  await clock.advance(200);
  assert.deepEqual(sent, [[1, true], [2, true], [1, true], [2, true], [1, true], [2, true]]);
  sent.length = 0;
  pads.release(10);
  pads.release(10);
  pads.releaseAll();
  await clock.advance(1000);
  assert.deepEqual(sent, [[1, false], [2, false]]);
  assert.equal(clock.pending(), 0);
});

test("two fingers on one pad: released when both are gone", () => {
  const { sent, pads } = setupPads();
  pads.press(1, 10);
  pads.press(1, "key Space");
  pads.release(10);
  assert.deepEqual(sent, [[1, true]]);
  pads.release("key Space");
  assert.deepEqual(sent.at(-1), [1, false]);
});

test("after connecting every button's state is sent once", () => {
  const { sent, pads } = setupPads();
  pads.press(2, 1);
  sent.length = 0;
  pads.sendAll([1, 2, 3]);
  assert.deepEqual(sent, [[1, false], [2, true], [3, false]]);
});

function setupStream() {
  const clock = fakeClock();
  const sent = [];
  const world = { buffered: 0, axes: { pitch: true, roll: true, yaw: true } };
  const stream = createTiltStream({
    timers: clock.timers,
    send: (data) => sent.push(Buffer.from(data).toString("latin1")),
    buffered: () => world.buffered,
    axes: () => world.axes,
  });
  return { clock, sent, world, stream };
}
const angles = { pitch: 1, roll: 2, yaw: 3 };

test("every reading is sent; a still phone is repeated every 100 ms", async () => {
  const { clock, sent, stream } = setupStream();
  for (let i = 0; i < 6; i++) {
    stream.reading(angles);
    await clock.advance(16);
  }
  assert.equal(sent.length, 6);
  await clock.advance(400);
  assert.equal(sent.length, 10);
  stream.stop();
  await clock.advance(1000);
  assert.equal(sent.length, 10);
});

test("skips while the socket is backed up", async () => {
  const { clock, sent, world, stream } = setupStream();
  world.buffered = 1000;
  stream.reading(angles);
  assert.equal(sent.length, 0);
  world.buffered = 0;
  await clock.advance(100);
  assert.equal(sent.length, 1);
});

test("switched-off axes are left out", () => {
  const { sent, world, stream } = setupStream();
  world.axes = { pitch: false, roll: true, yaw: false };
  stream.reading(angles);
  assert.ok(sent[0].includes("/gyro/roll"));
  assert.ok(!sent[0].includes("/gyro/pitch") && !sent[0].includes("/gyro/yaw"));
  world.axes = { pitch: false, roll: false, yaw: false };
  stream.reading(angles);
  assert.equal(sent.length, 1);
});
