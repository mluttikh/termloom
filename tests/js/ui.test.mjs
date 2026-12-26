// The editor's plain error messages (ui.js plainError): what to do, rather than a status code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { plainError, h } from "../../src/termloom/editor/ui.js";
import { an } from "../../src/termloom/editor/fields.js";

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

test("password managers leave the editor's boxes alone, but not the token box", () => {
  // A small stand-in for the DOM: what h() uses.
  globalThis.document = { createElement: (tag) => ({ tag, attrs: {}, dataset: {}, className: "",
    get type() { return this.attrs.type || (tag === "input" ? "text" : ""); },
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener() {}, append() {} }) };
  try {
    const marked = (el) => el.attrs["data-lpignore"] === "true" && "data-1p-ignore" in el.attrs && "data-bwignore" in el.attrs && el.attrs["data-form-type"] === "other";
    assert.ok(marked(h("input", { name: "name", class: "ed-input" })), "a name box");
    assert.ok(marked(h("input", { type: "search" })));
    assert.ok(marked(h("textarea", { rows: 2 })));
    assert.ok(!marked(h("input", { type: "password", id: "ed-token" })), "the token box: a password manager may keep it");
    assert.ok(!marked(h("input", { type: "checkbox" })));
    assert.ok(!marked(h("button", { type: "button" })));
  } finally {
    delete globalThis.document;
  }
});

test("children in lists of lists stay elements, not their web address as text", () => {
  const element = (tag) => ({ tag, nodeType: 1, kids: [], append(x) { this.kids.push(x); }, setAttribute() {} });
  globalThis.document = /** @type {any} */ ({ createElement: element });
  try {
    const link = h("a", { href: "#class=Parcel" }, "Parcel");
    assert.deepEqual(h("p", {}, "Also: ", [["", [["", link], [", ", null, "Pallet"]]]]).kids, ["Also: ", "", "", link, ", ", "Pallet"]);
  } finally { delete globalThis.document; }
});

test("a or an, as a name sounds", () => {
  assert.deepEqual(["Shipment", "Award notice", "Unit", "Hour", "Euro pallet", "Undelivered parcel", "ontology"].map(an),
    ["a Shipment", "an Award notice", "a Unit", "an Hour", "a Euro pallet", "an Undelivered parcel", "an ontology"]);
});
