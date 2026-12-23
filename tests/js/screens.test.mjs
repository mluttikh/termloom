// Each file of the editor that uses its state (state.js) loads on its own, whichever is first: a file needs only what it
// imports. app.js isn't one of them: it starts the editor.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const EDITOR = new URL("../../src/termloom/editor/", import.meta.url);
const files = readdirSync(EDITOR).filter((f) => f.endsWith(".js") && f !== "app.js"
  && /from "\.\/(state|nav)\.js"/.test(readFileSync(new URL(f, EDITOR), "utf8")));

const alone = (file) => new Promise((resolve) => execFile(process.execPath,
  ["--input-type=module", "-e", `await import(${JSON.stringify(new URL(file, EDITOR).href)})`],
  { cwd: fileURLToPath(EDITOR) }, (error, out, said) => resolve(error ? `${file}: ${said.split("\n").find((l) => /Error/.test(l))}` : null)));

test("every screen loads on its own", async () => {
  assert.ok(files.length > 20);
  const problems = [];
  for (let i = 0; i < files.length; i += 6) problems.push(...await Promise.all(files.slice(i, i + 6).map(alone)));
  assert.deepEqual(problems.filter(Boolean), []);
});

test("an import of the state is the state as it is now", async () => {
  const state = await import("../../src/termloom/editor/state.js");
  assert.equal(state.editor, null);
  state.setState({ editor: { dirty: true }, module: "fleet" });
  assert.equal(state.module, "fleet");
  assert.equal(state.isDirty(), true);
  state.setState({ editor: null, module: "" });
  assert.equal(state.isDirty(), false);
});
