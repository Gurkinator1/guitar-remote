import test from "node:test";
import assert from "node:assert/strict";
import { chooseLink, parseLink } from "../link.js";

const secret = "0123456789abcdef".repeat(2);
const good = `10.0.0.2:9001,${secret}`;

test("parses the QR link", () => {
  assert.deepEqual(parseLink(`#${good}`), { text: good, url: `ws://10.0.0.2:9001/${secret}` });
  assert.equal(parseLink(good).text, good);
});

test("rejects everything else", () => {
  for (const bad of [
    "", "#", null, undefined, 5, {},
    `#10.0.0.256:9001,${secret}`, `#10.0.0.2:0,${secret}`, `#10.0.0.2:70000,${secret}`,
    `#10.0.0.2,${secret}`, `#example.com:9001,${secret}`, `#10.0.0.2:9001,${secret.slice(1)}`,
    `#10.0.0.2:9001,${secret.toUpperCase()}`, `#10.0.0.2:9001,${secret}0`,
    `#10.0.0.2:9001/x,${secret}`, `#10.0.0.2:9001,${secret}&a=1`,
  ]) assert.equal(parseLink(bad), null, String(bad));
});

test("which link to use", () => {
  const other = `10.0.0.3:9001,${secret}`;
  assert.deepEqual(chooseLink(`#${other}`, good), { link: parseLink(other), fresh: true, bad: false });
  assert.deepEqual(chooseLink("", good), { link: parseLink(good), fresh: false, bad: false });
  assert.deepEqual(chooseLink("#nonsense", good), { link: parseLink(good), fresh: false, bad: true });
  assert.deepEqual(chooseLink("", "corrupt"), { link: null, fresh: false, bad: false });
});
