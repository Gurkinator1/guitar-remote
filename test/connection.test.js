import test from "node:test";
import assert from "node:assert/strict";
import { createConnection } from "../connection.js";
import { fakeClock } from "./fakes.js";

function setup(answer) {
  const clock = fakeClock();
  const sockets = [];
  const states = [];
  let opens = 0;
  class Socket {
    constructor(url) {
      Object.assign(this, { url, readyState: 0, sent: [], bufferedAmount: 0, closed: false, echo: true });
      sockets.push(this);
    }
    send(data) {
      this.sent.push(data);
      if (this.echo && typeof data === "string") clock.timers.setTimeout(() => this.onmessage?.({ data }), 7);
    }
    close() { this.closed = true; this.readyState = 3; }
    accept() { this.readyState = 1; this.onopen(); }
    drop() { this.readyState = 3; this.onclose({ code: 1006 }); }
  }
  const world = { answer };
  const connection = createConnection({
    WebSocket: Socket,
    timers: clock.timers,
    now: clock.now,
    permission: async () => world.answer,
    onState: (state, rtt) => states.push([state, rtt]),
    onOpen: () => opens++,
  });
  const live = () => sockets.filter((s) => !s.closed && s.readyState < 2);
  return { clock, sockets, states, connection, world, live, opens: () => opens, socket: () => sockets.at(-1) };
}

test("waits for a start, then connects and measures the round trip", async () => {
  const t = setup();
  t.connection.setTarget("ws://a");
  assert.equal(t.connection.state(), "idle");
  assert.equal(t.sockets.length, 0);
  t.connection.start();
  assert.equal(t.connection.state(), "connecting");
  assert.equal(t.connection.send(new Uint8Array(1)), false);
  t.socket().accept();
  await t.clock.advance(20);
  assert.deepEqual(t.states.at(-1), ["connected", 7]);
  assert.equal(t.opens(), 1);
  assert.equal(t.connection.send(new Uint8Array(1)), true);
  await t.clock.advance(20000);
  assert.equal(t.sockets.length, 1);
  assert.equal(t.socket().sent.filter((m) => typeof m === "string").length, 21);
});

test("reconnects with growing delays up to 5 s", async () => {
  const t = setup();
  t.connection.setTarget("ws://a");
  t.connection.start();
  for (const delay of [500, 1000, 2000, 4000, 5000, 5000]) {
    const count = t.sockets.length;
    t.socket().drop();
    await t.clock.advance(delay - 1);
    assert.equal(t.sockets.length, count);
    assert.equal(t.connection.state(), "unreachable");
    await t.clock.advance(1);
    assert.equal(t.sockets.length, count + 1);
    assert.equal(t.live().length, 1);
  }
  t.socket().accept();
  t.socket().drop();
  await t.clock.advance(500);
  assert.equal(t.sockets.length, 8);
});

test("a dead link is closed and reopened after 4 s without echo", async () => {
  const t = setup();
  t.connection.setTarget("ws://a");
  t.connection.start();
  const first = t.socket();
  first.accept();
  await t.clock.advance(3000);
  first.echo = false;
  await t.clock.advance(4000);
  assert.equal(first.closed, false);
  await t.clock.advance(1100);
  assert.equal(first.closed, true);
  assert.equal(t.sockets.length, 2);
  assert.equal(t.live().length, 1);
});

test("junk from the server is ignored", async () => {
  const t = setup();
  t.connection.setTarget("ws://a");
  t.connection.start();
  t.socket().echo = false;
  t.socket().accept();
  const before = t.states.length;
  for (const data of ["hello", "ping x", "", new ArrayBuffer(4)]) t.socket().onmessage({ data });
  assert.equal(t.states.length, before);
});

test("events of an abandoned socket have no effect", async () => {
  const t = setup();
  t.connection.setTarget("ws://a");
  t.connection.start();
  const old = t.socket();
  const { onopen, onclose, onmessage } = old;
  t.connection.setTarget("ws://b");
  assert.equal(old.closed, true);
  assert.equal(t.socket().url, "ws://b");
  old.readyState = 1;
  onopen();
  onmessage({ data: "ping 0" });
  onclose({ code: 1000 });
  await t.clock.advance(100);
  assert.equal(t.opens(), 0);
  assert.equal(t.sockets.length, 2);
  assert.equal(t.connection.state(), "connecting");
  assert.equal(t.live().length, 1);
});

test("a new link switches over while connected; forgetting it closes", async () => {
  const t = setup();
  t.connection.setTarget("ws://a");
  t.connection.start();
  t.socket().accept();
  t.connection.setTarget("ws://b");
  assert.equal(t.live().length, 1);
  assert.equal(t.socket().url, "ws://b");
  t.connection.setTarget(null);
  assert.equal(t.connection.state(), "setup");
  assert.equal(t.live().length, 0);
  await t.clock.advance(20000);
  assert.equal(t.sockets.length, 2);
});

test("a hanging attempt is abandoned after 5 s", async () => {
  const t = setup();
  t.connection.setTarget("ws://a");
  t.connection.start();
  await t.clock.advance(4999);
  assert.equal(t.sockets[0].closed, false);
  await t.clock.advance(1);
  assert.equal(t.sockets[0].closed, true);
  assert.equal(t.connection.state(), "unreachable");
});

test("but not while the permission prompt is open", async () => {
  const t = setup("prompt");
  t.connection.setTarget("ws://a");
  t.connection.start();
  await t.clock.advance(60000);
  assert.equal(t.sockets.length, 1);
  assert.equal(t.sockets[0].closed, false);
  t.connection.wake();
  await t.clock.advance(1);
  assert.equal(t.sockets.length, 1);
  t.world.answer = "granted";
  await t.clock.advance(5000);
  assert.equal(t.sockets[0].closed, true);
});

test("denied permission is reported, and recovery works", async () => {
  const t = setup("denied");
  t.connection.setTarget("ws://a");
  t.connection.start();
  t.socket().drop();
  await t.clock.advance(1);
  assert.equal(t.connection.state(), "denied");
  t.world.answer = "granted";
  t.connection.wake();
  t.socket().accept();
  assert.equal(t.connection.state(), "connected");
});

test("waking retries at once", async () => {
  const t = setup();
  t.connection.setTarget("ws://a");
  t.connection.start();
  for (let i = 0; i < 5; i++) {
    t.socket().drop();
    await t.clock.advance(5000);
  }
  t.socket().drop();
  const count = t.sockets.length;
  t.connection.wake();
  assert.equal(t.sockets.length, count + 1);
  assert.equal(t.live().length, 1);
});

test("a constructor that throws counts as unreachable", async () => {
  const clock = fakeClock();
  const connection = createConnection({
    WebSocket: class { constructor() { throw new Error("blocked"); } },
    timers: clock.timers, now: clock.now, permission: async () => undefined, onState() {}, onOpen() {},
  });
  connection.setTarget("ws://a");
  connection.start();
  assert.equal(connection.state(), "unreachable");
  await clock.advance(10000);
});

test("a failure while the permission prompt is open is not blamed on the computer", async () => {
  const t = setup("prompt");
  t.connection.setTarget("ws://a");
  t.connection.start();
  t.socket().drop();
  await t.clock.advance(1);
  assert.equal(t.connection.state(), "asking");
  assert.ok(!t.states.some(([state]) => state === "unreachable"));
  t.world.answer = "granted";
  await t.clock.advance(500);
  t.socket().drop();
  await t.clock.advance(1);
  assert.equal(t.connection.state(), "unreachable");
});

test("a computer that was reached before is unreachable, whatever the permission says", async () => {
  const t = setup("prompt");
  t.connection.setTarget("ws://a");
  t.connection.start();
  t.socket().accept();
  t.socket().drop();
  await t.clock.advance(1);
  assert.equal(t.connection.state(), "unreachable");
});
