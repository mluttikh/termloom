import test from "node:test";
import assert from "node:assert/strict";
import { writingProblems, contentWords, normalised } from "../../src/termloom/editor/writing.js";

const rules = (text, field = "usage", lang = "en", known = []) =>
  writingProblems(text, { field, lang, known: (w) => known.includes(w) }).map((p) => p.rule);

// Labelled sentences: what a check must find, and business wording it must leave alone.
const CLEAN = [
  ["usage", "Inventory must not be summed across dates; for a period, use the quantity on its last day, because inventory is a stock, not a flow."],
  ["usage", "If someone asks for 'delivery time' without saying which, ask whether they mean the promised time or the actual handover time."],
  ["usage", "Use the delivery date, not the dispatch date, for on-time performance, because the promise to the consignee is about the handover."],
  ["usage", "Count shipments, not parcels, for shipment volume, because one shipment can travel as several parcels."],
  ["usage", "Deleted shipments must not be counted, because they were never sent."],
  ["usage", "The agent must sign the bill of lading, because the carrier needs proof of the handover."],
  ["usage", "Gebruik Zending, niet Pakket, voor het volume, omdat een zending uit meerdere pakketten kan bestaan.", "nl"],
  ["scope", "Covers handing packed units to a carrier at our facility. For the handover to the consignee, see Delivery."],
  ["scope", "Use for goods sent by sea."],
  ["definition", "A charge under the EU VAT rules for goods shipped FOB.", "en", ["FOB"]],
  ["definition", "A vehicle model that the dealer sells; the model must be registered before sale."],
  ["example", "A pallet marked FRAGILE THIS SIDE UP."],
  ["guidance", "## Covers\nShipments to customers. Warehouse work is in Warehousing.\n\n## Defaults\n- Weights are in kilograms."],
];
const FOUND = [
  ["usage", "Use Parcel, not …, for …, because ….", "placeholder"],
  ["usage", "Use [this term] for volume, because it counts boxes.", "placeholder"],
  ["definition", "TODO: write the definition.", "placeholder"],
  ["usage", "The AI must use Shipment for volume, because parcels double count.", "addressed-to-ai"],
  ["usage", "You are an assistant for logistics; use Shipment for volume, because parcels double count.", "addressed-to-ai"],
  ["usage", "NEVER count parcels as shipments, because one shipment has several parcels.", "shouting"],
  ["scope", "Covers completed handovers. DO NOT COUNT failed attempts.", "shouting"],
  ["usage", "Count shipments, not parcels, because a shipment has several!!", "shouting"],
  ["usage", "Shipment should preferably be used for volume, because parcels double count.", "vague-modality"],
  ["usage", "Gebruik bij voorkeur Zending voor het volume, omdat pakketten dubbel tellen.", "vague-modality", "nl"],
  ["usage", "Use Shipment, not Parcel, for volume.", "missing-reason"],
  ["usage", "Use Shipment for volume, because https://wiki.example.org/volume says so.", "link-in-text"],
  ["definition", "A packed piece. Not to be confused with a shipment.", "use-in-definition"],
  ["usage", "Covers only outbound shipments.", "wrong-field"],
  ["scope", "Count only completed handovers.", "wrong-field"],
];

test("business wording passes every writing check", () => {
  for (const [field, text, lang, known] of CLEAN) assert.deepEqual(rules(text, field, lang, known), [], text);
});

test("each writing check finds what it is for", () => {
  for (const [field, text, rule, lang] of FOUND) assert.ok(rules(text, field, lang).includes(rule), `${rule}: ${text}`);
});

test("words for comparing texts", () => {
  assert.deepEqual(contentWords("Use the delivery date for the on-time rate."), ["delivery", "date", "time", "rate"]);
  assert.equal(normalised("  Count  Shipments, not parcels.  "), "count shipments, not parcels");
});

test("an abbreviation or a code between brackets is no placeholder", () => {
  const found = (s) => writingProblems(s, { field: "note" }).some((p) => p.rule === "placeholder");
  assert.deepEqual(["See the register [ERATV].", "The number is [NNN] and two letters."].map(found), [false, false]);
  assert.deepEqual(["Use [CUSTOMER_ID] here.", "From [DATE] on.", "Ask [NAME]."].map(found), [true, true, true]);
});
