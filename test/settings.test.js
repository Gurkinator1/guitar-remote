import test from "node:test";
import assert from "node:assert/strict";
import { addButton, createStore, defaults, fitColumns, moveButton, sanitize } from "../settings.js";

const memory = (entries = {}) => ({
  getItem: (k) => entries[k] ?? null,
  setItem: (k, v) => { entries[k] = String(v); },
  removeItem: (k) => { delete entries[k]; },
  entries,
});

test("missing, blocked and corrupt storage give defaults", () => {
  const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  for (const storage of [null, undefined, broken, memory(), memory({ "guitar-remote:settings": "{oops" })]) {
    const store = createStore(storage);
    assert.deepEqual(store.load(), defaults());
    assert.equal(store.link(), null);
  }
  assert.equal(createStore(broken).save(defaults()), false);
  assert.equal(createStore(null).saveLink("x"), false);
});

test("hostile data", () => {
  for (const data of [null, 1, "x", [], { buttons: "no", columns: "2", vibrate: 1, tilt: 4, centre: "up" }]) {
    assert.deepEqual(sanitize(data), defaults());
  }
  const out = sanitize({
    buttons: [null, 3, { n: 0 }, { n: 1.5 }, { n: "2" }, { n: 99 }, { n: 2, name: "x".repeat(99) }, { n: 2 }, { n: 3, name: {} }],
    columns: 7,
    tilt: { on: true, pitch: false, evil: true },
    centre: [0, 0, 1.5],
    extra: 1,
  });
  assert.deepEqual(out.buttons, [{ n: 2, name: "x".repeat(24) }, { n: 3, name: "" }]);
  assert.equal(out.columns, 1);
  assert.deepEqual(out.tilt, { on: true, pitch: false, roll: true, yaw: true });
  assert.deepEqual(out.centre, [0, 0, 1]);
  assert.equal("extra" in out, false);
  for (const centre of [[0, 0, 0], [1, 2], [NaN, 0, 1], [0, 0, 9]]) assert.equal(sanitize({ centre }).centre, null);
  const many = Array.from({ length: 40 }, (_, i) => ({ n: (i % 16) + 1, name: "" }));
  assert.equal(sanitize({ buttons: many }).buttons.length, 16);
  assert.deepEqual(sanitize({ buttons: [] }).buttons, []);
});

test("saves and loads", () => {
  const store = createStore(memory());
  const settings = { ...defaults(), columns: 3, centre: [0, 1, 0] };
  store.save(settings);
  assert.deepEqual(store.load(), settings);
  const link = `1.2.3.4:5,${"a".repeat(32)}`;
  store.saveLink(link);
  assert.equal(store.link(), link);
  store.saveLink(null);
  assert.equal(store.link(), null);
});

test("new buttons take the lowest free number, up to 16", () => {
  const buttons = [{ n: 2, name: "a" }, { n: 3, name: "b" }];
  assert.equal(addButton(buttons).n, 1);
  assert.equal(addButton(buttons).n, 4);
  while (addButton(buttons));
  assert.equal(buttons.length, 16);
});

test("reorder keeps numbers", () => {
  const buttons = [{ n: 1 }, { n: 2 }];
  moveButton(buttons, 0, -1);
  moveButton(buttons, 0, 1);
  assert.deepEqual(buttons, [{ n: 2 }, { n: 1 }]);
});

test("columns grow only when pads would be too flat", () => {
  assert.equal(fitColumns(2, 1, 300, 400), 1);
  assert.equal(fitColumns(0, 2, 300, 400), 2);
  assert.equal(fitColumns(16, 1, 300, 420), 3);
  assert.equal(fitColumns(16, 1, 820, 280), 4);
});
