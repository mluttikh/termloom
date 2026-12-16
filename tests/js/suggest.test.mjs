import { test } from "node:test";
import assert from "node:assert/strict";
import { changeLines, fieldsOf } from "../../src/termloom/editor/suggest.js";

const JSON_ = {
  labels: { en: "Pallet", nl: "Pallet" }, definitions: { en: "A flat structure." }, scope: {},
  synonyms: { en: ["skid"] }, examples: { texts: { en: ["A Euro pallet."] }, items: [] },
  broader: ["https://e.org/shipping-unit"], related: [],
  usage: { en: ["Count pallets, not cartons, for storage costs."] },
  sources: [{ text: "ISO 445:2013", lang: "" }, { url: "https://www.epal-pallets.org/" }],
};

test("Suggest mode: each change as a line suggestions.py reads", () => {
  const before = fieldsOf(JSON_, { "https://e.org/shipping-unit": "Shipping unit" });
  assert.deepEqual([before.broader, before.sources], [["Shipping unit"], ["ISO 445:2013", "https://www.epal-pallets.org/"]]);
  const after = structuredClone(before);
  after.definitions.en = "A flat  structure that \"supports\" goods. ";
  after.labels.nl = "";
  after.scope.en = "Not boxes.";
  after.synonyms.en = ["Skid", "dolly"]; // "Skid" is the same synonym: case doesn't count
  after.examples.en = [];
  after.broader = ["Load carrier"];
  after.related = ["Container"];
  after.usage.en = ["Count pallets, not cartons, for storage costs.", "Use Pallet, not Skid, in contracts; skid is the old word."];
  after.sources = ["https://www.epal-pallets.org/", "EN 13698-1"];
  assert.deepEqual(changeLines(before, after, ["en", "nl"]), [
    '- Definition (en): "A flat structure that \\"supports\\" goods."',
    '- Scope note (en): "Not boxes."',
    "- Name (nl): none",
    '- Add synonym (en): "dolly"',
    '- Remove example (en): "A Euro pallet."',
    '- Add usage rule (en): "Use Pallet, not Skid, in contracts; skid is the old word."',
    '- Add broader term: "Load carrier"',
    '- Remove broader term: "Shipping unit"',
    '- Add related term: "Container"',
    '- Add source: "EN 13698-1"',
    '- Remove source: "ISO 445:2013"',
  ]);
  assert.deepEqual(changeLines(before, structuredClone(before), ["en", "nl"]), []);
});
