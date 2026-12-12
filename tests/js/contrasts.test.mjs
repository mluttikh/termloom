import { test } from "node:test";
import assert from "node:assert/strict";
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { textMentions, contrastIndex, notConfusedWith, oneSided } from "../../src/termloom/editor/contrasts.js";

const BASE = "https://example.org/t/";
const settings = {
  baseIri: BASE, languages: ["en", "nl"], defaultLanguage: "en", prefixes: { t: BASE, skos: "http://www.w3.org/2004/02/skos/core#" },
  statuses: { draft: "http://purl.org/adms/status/UnderDevelopment" }, modules: [{ id: "fleet", path: "vocab/fleet" }],
};
const term = (id, en, nl) => `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .\n@prefix t: <${BASE}> .\n\nt:${id}\n    a skos:Concept ;\n    skos:prefLabel "${en}"@en, "${nl}"@nl ;\n    skos:inScheme t:fleet .\n`;
const V = new Vocabulary(settings, Object.fromEntries([["delivery", "Delivery", "Levering"], ["dispatch", "Dispatch", "Verzending"],
  ["shipment", "Shipment", "Zending"], ["parcel", "Parcel", "Pakket"], ["carrier", "Carrier", "Vervoerder"], ["consignee", "Consignee", "Ontvanger"]]
  .map(([id, en, nl]) => [`vocab/fleet/${id}.ttl`, term(id, en, nl)])));
const contrasts = (text, lang = "en") => textMentions(V, {}, text, { lang, self: BASE + "delivery" }).map((m) => `${m.iri.slice(BASE.length)}${m.contrast ? "!" : ""}`);

// Hand-labelled: "!" marks a contrast.
const CASES = [
  ["Use the delivery date, not the dispatch date, for on-time performance, because the promise to the consignee is about the handover.", ["dispatch!", "consignee"]],
  ["Covers completed handovers only; a failed attempt is not a delivery. For handing goods to a carrier, see Dispatch.", ["carrier", "dispatch!"]],
  ["Count deliveries, not shipments, for driver workload, because one shipment can arrive in several deliveries.", ["shipment!", "shipment"]],
  ["Count shipments, not parcels, for shipment volume.", ["shipment", "parcel!", "shipment"]],
  ["Not to be confused with Dispatch or Shipment.", ["dispatch!", "shipment!"]],
  ["Use this rather than Dispatch; the carrier signs for it.", ["dispatch!", "carrier"]],
  ["Unlike a shipment, a delivery has one address.", ["shipment!"]],
  ["The consignee does not include the carrier in the count.", ["consignee", "carrier"]],
  ["Ask the carrier, and the consignee.", ["carrier", "consignee"]],
  ["If the carrier fails, use a parcel.", ["carrier", "parcel"]],
  ["Voor het overdragen aan een vervoerder, zie Verzending.", ["carrier", "dispatch!"], "nl"],
  ["Gebruik de leverdatum, niet de verzending.", ["dispatch!"], "nl"],
];

test("a name is a contrast after a cue in its clause, else a plain mention", () => {
  for (const [text, want, lang] of CASES) assert.deepEqual(contrasts(text, lang), want, text);
});

test("the index gives both sides, and contrasts made from one side", () => {
  const texts = {
    [BASE + "delivery"]: [{ field: "scope", lang: "en", text: "For handing goods to a carrier, see Dispatch." },
      { field: "usage", lang: "en", text: "Count deliveries, not shipments, for driver workload." }],
    [BASE + "dispatch"]: [{ field: "scope", lang: "en", text: "For the handover to the consignee, see Delivery." }],
  };
  const index = contrastIndex(V, {}, (iri) => texts[iri] || []);
  assert.deepEqual(notConfusedWith(index, BASE + "dispatch"), [
    { key: BASE + "delivery", from: [{ iri: BASE + "dispatch", field: "scope" }, { iri: BASE + "delivery", field: "scope" }] }]);
  assert.deepEqual(notConfusedWith(index, BASE + "shipment"), [{ key: BASE + "delivery", from: [{ iri: BASE + "delivery", field: "usage" }] }]);
  assert.deepEqual(oneSided(index), [{ from: BASE + "delivery", to: BASE + "shipment", field: "usage", lang: "en" }]);
  assert.deepEqual((index.into.get(BASE + "carrier") || []).map((m) => [m.iri.slice(BASE.length), m.field, m.contrast]), [["delivery", "scope", false]]);
});
