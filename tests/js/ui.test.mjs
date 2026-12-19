// The editor's plain error messages (ui.js plainError): what to do, rather than a status code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { plainError } from "../../src/termloom/editor/ui.js";

const err = (message, status) => Object.assign(new Error(message), status ? { status } : {});

test("common failures say what to do", () => {
  assert.match(plainError(err("PUT contents failed: 401 Bad credentials", 401)), /sign-in has expired.*changes are kept/);
  assert.match(plainError(err("failed: 403 API rate limit exceeded", 403)), /limiting requests/);
  assert.match(plainError(err("failed: 403 Resource not accessible", 403)), /isn't allowed/);
  assert.match(plainError(Object.assign(err("Saving failed: 403 Resource not accessible by personal access token", 403), { needs: "Contents: Read and write" })),
    /token isn't allowed to do this: it needs the permission Contents: Read and write\. On GitHub, edit the token/);
  assert.match(plainError(err("failed: 502", 502)), /Try again in a minute/);
  assert.match(plainError(new TypeError("Failed to fetch")), /connection failed/);
});

test("messages already written for people are kept", () => {
  const conflict = Object.assign(new Error("Someone else changed this term in the meantime."), { name: "ConflictError" });
  assert.equal(plainError(conflict), "Someone else changed this term in the meantime.");
  assert.equal(plainError(err("A file vocab/x.ttl already exists.")), "A file vocab/x.ttl already exists.");
});
