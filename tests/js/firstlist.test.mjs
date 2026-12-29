// Somebody's own list of words, as the start screen (startview.js) reads it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isHeading, listAsSheet, listedIds, records, unknownColumns } from "../../src/termloom/editor/sheet.js";
import { parseCsv, readPasted } from "../../src/termloom/editor/workbook.js";

const read = (text, skip = false) => {
  const { table, firstRow } = listAsSheet(readPasted(text, isHeading), skip);
  return records(table, firstRow);
};

test("a pasted column: a name on each line, with its commas", () => {
  assert.deepEqual(read("Pallet\nCrate, wooden\r\n\nQuay\n"), [[1, { label: "Pallet", definition: "" }], [2, { label: "Crate, wooden", definition: "" }], [4, { label: "Quay", definition: "" }]]);
});

test("cells from a spreadsheet: the second column is what it means", () => {
  assert.deepEqual(read('Pallet\tA platform, flat\tx\n19" rack\t"A rack\nof ""19"" inch"'), [[1, { label: "Pallet", definition: "A platform, flat" }], [2, { label: '19" rack', definition: 'A rack\nof "19" inch' }]]);
  assert.deepEqual(read("Woord\tBetekenis\nPallet\tEen vlak", true), [[2, { label: "Pallet", definition: "Een vlak" }]]);
});

test("a heading that termloom knows decides what the columns are", () => {
  assert.deepEqual(read("Meaning\tTerm\nA platform\tPallet"), [[2, { definition: "A platform", label: "Pallet" }]]);
  assert.deepEqual(read("name;description;broader\nTruck;Big;Vehicle"), [[2, { label: "Truck", definition: "Big", broader: "Vehicle" }]]);
  assert.deepEqual(unknownColumns(["Term", "Owner", "definition@nl", ""], { languages: ["en", "nl"], defaultLanguage: "en" }), ["owner"]);
});

test("the identifiers that a list takes", () => {
  assert.deepEqual([...listedIds(listAsSheet([["Euro pallet"], [""], ["Crate"]]).table)], ["euro-pallet", "crate"]);
});

test("a quote inside a cell is a character of it", () => {
  assert.deepEqual(parseCsv('a,19" rack,"x, ""y"""\nb,c,d'), [["a", '19" rack', 'x, "y"'], ["b", "c", "d"]]);
});
