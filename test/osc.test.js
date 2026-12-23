import test from "node:test";
import assert from "node:assert/strict";
import { bundle, encode } from "../osc.js";

const hex = (bytes) => Buffer.from(bytes).toString("hex");
const text = (s) => Buffer.from(s, "latin1").toString("hex");

test("button message", () => {
  assert.equal(hex(encode("/button/1", "f", [1])), text("/button/1\0\0\0,f\0\0") + "3f800000");
  assert.equal(hex(encode("/button/12", "f", [0])), text("/button/12\0\0,f\0\0") + "00000000");
});

test("an address of a multiple of 4 still gets its terminator", () => {
  assert.equal(hex(encode("/abc")), text("/abc\0\0\0\0,\0\0\0"));
});

test("int and double", () => {
  assert.equal(hex(encode("/a", "id", [-2, 1.5])), text("/a\0\0,id\0") + "fffffffe" + "3ff8000000000000");
});

test("unknown type", () => assert.throws(() => encode("/a", "s", ["x"])));

test("bundle", () => {
  const expected = text("#bundle\0") + "0000000000000001"
    + "00000014" + text("/gyro/pitch\0,f\0\0") + "41200000"
    + "00000014" + text("/gyro/roll\0\0,f\0\0") + "c0a00000";
  assert.equal(hex(bundle([encode("/gyro/pitch", "f", [10]), encode("/gyro/roll", "f", [-5])])), expected);
});
