// The spreadsheet round trip in the browser, for comparison with termloom's Python code: export every
// module, read the given workbooks and CSV files, and plan the import of the given tables.
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { exportSheet, columnHelp, writeXlsx, readTable, toCsv, planImport, sentence } from "../../src/termloom/editor/sheet.js";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { settings, files, read = [], imports = [] } = JSON.parse(input);
const V = new Vocabulary(settings, files);
const out = { sheets: {}, xlsx: {}, csv: {}, read: [], imports: [] };
for (const m of [...settings.modules.map((x) => [x.id]), null]) {
  const key = m ? m[0] : "*";
  const sheet = exportSheet(V, m);
  out.sheets[key] = sheet;
  out.xlsx[key] = Buffer.from(writeXlsx(sheet, columnHelp(settings))).toString("base64");
  out.csv[key] = toCsv(sheet);
}
for (const b64 of read) out.read.push(await readTable(new Uint8Array(Buffer.from(b64, "base64"))));
for (const { table, module } of imports) {
  const plan = planImport(V, table, module);
  out.imports.push({ changes: plan.changes, problems: plan.problems, notes: plan.notes, items: plan.items, sentences: plan.items.map(sentence), unchanged: plan.unchanged, message: plan.message });
}
process.stdout.write(JSON.stringify(out));
