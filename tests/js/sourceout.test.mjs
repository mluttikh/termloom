import assert from "node:assert/strict";
import { test } from "node:test";
import { isbn13, outwardNames } from "../../src/termloom/editor/sourceout.js";

const of = (...data) => outwardNames({ baseIri: "https://x.example/def/", defaultLanguage: "en", sourceFiles: data.map((d, i) => ({ key: `s${i}`, data: { title: `T${i}`, ...d }, text: "" })) }).map((x) => x.iri);
const own = "https://x.example/def/sources/s0";

test("a source goes by its DOI, else its web address, else the ISBN of a whole book, else its name here", () => {
  const isbn = "978-0-691-17081-7", url = "https://y.example/a", doi = "https://doi.org/10.1/x";
  assert.deepEqual(of({ type: "book", doi, url, isbn }), ["https://doi.org/10.1/x"]);
  assert.deepEqual(of({ type: "book", url, isbn }), [url]);
  assert.deepEqual(of({ type: "book", isbn }), ["urn:isbn:9780691170817"]);
  for (const part of [{ genre: "chapter" }, { in: "A handbook" }, { isbn: "978-0-691-17081-8" }, { type: "report" }]) assert.deepEqual(of({ type: "book", isbn, ...part }), [own]);
  assert.deepEqual(of({ type: "document", number: "DOC12345" }), [own]);
  assert.deepEqual(of({ type: "document", access: "restricted" }), [""]);
});

test("two at one address keep their names here, and so does one within the vocabulary; an address is always a valid IRI", () => {
  const url = "https://y.example/a";
  assert.deepEqual(of({ type: "webpage", url }, { type: "webpage", url }), [own, own.replace("s0", "s1")]);
  assert.deepEqual(of({ type: "webpage", url: "https://x.example/def/pallet" }), [own]);
  assert.deepEqual(of({ type: "webpage", url: 'https://y.example/a b<"c">' }), ["https://y.example/a%20b%3C%22c%22%3E"]);
});

test("an ISBN with 10 digits becomes one with 13, and a wrong one nothing", () => {
  assert.equal(isbn13("0-691-17081-9"), "9780691170817");
  assert.equal(isbn13("0-8044-2957-X"), "9780804429573");
  for (const x of ["0-691-17081-4", "123", "", "978069117081X"]) assert.equal(isbn13(x), "", x);
});
