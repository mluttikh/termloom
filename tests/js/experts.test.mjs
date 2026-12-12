import test from "node:test";
import assert from "node:assert/strict";
import { handle, iriOf, parse, stewardHref } from "../../src/termloom/editor/experts.js";

test("experts are written as @name and stored as their GitHub page, as experts.py does", () => {
  assert.equal(handle("https://github.com/ana-ops"), "@ana-ops");
  assert.equal(iriOf("@ana-ops"), "https://github.com/ana-ops");
  assert.equal(iriOf("ana-ops"), "https://github.com/ana-ops");
  assert.equal(handle("https://github.com/orgs/acme/teams/fleet"), "@acme/fleet");
  assert.equal(iriOf("@acme/fleet"), "https://github.com/orgs/acme/teams/fleet");
  assert.equal(iriOf("ana@example.org"), "mailto:ana@example.org");
  assert.equal(handle("mailto:ana@example.org"), "ana@example.org");
  assert.equal(iriOf("Ana from operations"), "");
  assert.deepEqual(parse("@a; @b,\n@c"), ["@a", "@b", "@c"]);
  assert.equal(stewardHref("@fleet-owner"), "https://github.com/fleet-owner");
  assert.equal(stewardHref(""), null);
  const ghes = "https://github.acme.example"; // GitHub Enterprise Server: its own users
  assert.equal(iriOf("@ana", ghes), `${ghes}/ana`);
  assert.equal(handle(`${ghes}/ana`, ghes), "@ana");
  assert.equal(handle("https://github.com/ana", ghes), "https://github.com/ana");
});
