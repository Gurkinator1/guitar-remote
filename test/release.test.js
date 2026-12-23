import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (file) => readFileSync(new URL(file, root));
const worker = read("sw.js").toString();
const files = JSON.parse(worker.match(/const FILES = (\[[^\]]*?),?\s*\];/)[1] + "]");

test("the offline copy holds every file of the site", () => {
  const site = readdirSync(root).filter((f) => /\.(html|css|js|svg|png|webmanifest)$/.test(f) && f !== "sw.js");
  assert.deepEqual([...files].sort(), site.sort());
});

test("the version changes with the files", () => {
  const hash = createHash("sha256").update(worker.replace(/const VERSION = "[^"]*";/, ""));
  for (const file of files) hash.update(file).update(read(file));
  const wanted = hash.digest("hex").slice(0, 12);
  assert.equal(worker.match(/const VERSION = "([^"]*)";/)[1], wanted, `set VERSION in sw.js to "${wanted}"`);
});
