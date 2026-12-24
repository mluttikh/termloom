// The answers to the terms data asks for, as the editor reads and writes them (answers.js; answers.py does the same).
import { test } from "node:test";
import assert from "node:assert/strict";
import { answersPath, answersText, answerTo, isAnswersPath, readAnswers, sourceOf, withAnswer } from "../../src/termloom/editor/answers.js";
import { requests } from "../../src/termloom/editor/datause.js";

const T = "https://example.org/acme/def/";
const same = (iri) => iri;
const wanted = { id: "Stock.on_hand", column: "mart.fct_stock.on_hand", description: "Units in stock" };
const DATA = [{ name: "mart", label: "mart 1.0", uses: {}, wanted: [wanted, { table: "mart.dim_party", description: "A company" }],
  answers: { "Stock.on_hand": { asked: "Units in stock", term: T + "quantity-on-hand" } } }];

test("a source has one file of answers", () => {
  assert.equal(answersPath("logistics-mart"), "data/logistics-mart.answers.json");
  assert.ok(isAnswersPath("data/logistics-mart.answers.json"));
  assert.ok(!["data/logistics-mart.bindings.json", "data/a/b.answers.json", "x/data/a.answers.json"].some(isAnswersPath));
  assert.equal(sourceOf("data/logistics-mart.answers.json"), "logistics-mart");
});

test("an answer is written beside the others, in termloom's order", () => {
  const [r, party] = requests(DATA, same);
  const one = withAnswer("", party, { no: "It is a “party”." });
  const two = withAnswer(one, r, { term: T + "quantity-on-hand" });
  assert.equal(two, `{
 "Stock.on_hand": {
  "asked": "Units in stock",
  "term": "${T}quantity-on-hand"
 },
 "mart.dim_party": {
  "asked": "A company",
  "no": "It is a “party”."
 }
}\n`);
  assert.equal(withAnswer(two, r, null), one);
  assert.equal(withAnswer(one, party, null), null, "no answers: no file");
  assert.equal(answersText({}), null);
  assert.deepEqual([readAnswers("[1]"), readAnswers("{"), readAnswers(null)], [{}, {}, {}]);
});

test("an answer is to the words of the request, and to a term that is there", () => {
  const { answers } = DATA[0];
  assert.deepEqual(answerTo(answers, wanted, same), { term: T + "quantity-on-hand" });
  assert.equal(answerTo(answers, { ...wanted, description: "Units sold" }, same), null);
  assert.equal(answerTo(answers, wanted, () => ""), null, "the term is gone");
  assert.deepEqual(answerTo(answers, wanted, () => T + "stock"), { term: T + "stock" }, "it was renamed");
  assert.deepEqual(requests(DATA, same).map((r) => [r.key, r.answer]), [["mart/Stock.on_hand", { term: T + "quantity-on-hand" }], ["mart/mart.dim_party", null]]);
});
