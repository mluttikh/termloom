// Spreadsheets as files in the browser, for comparison with termloom's Python code: write every module's sheet as
// Excel and CSV, and read the given workbooks and CSV files.
import { Vocabulary } from "../../src/termloom/editor/model.js";
import { exportSheet, columnHelp } from "../../src/termloom/editor/sheet.js";
import { readTable, toCsv, writeXlsx } from "../../src/termloom/editor/workbook.js";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { settings, files, read = [] } = JSON.parse(input);
const V = new Vocabulary(settings, files);
const out = { sheets: {}, xlsx: {}, csv: {}, read: [] };
for (const m of [...settings.modules.map((x) => [x.id]), null]) {
  const key = m ? m[0] : "*";
  const sheet = exportSheet(V, m);
  out.sheets[key] = sheet;
  out.xlsx[key] = Buffer.from(writeXlsx(sheet, columnHelp(settings))).toString("base64");
  out.csv[key] = toCsv(sheet);
}
for (const b64 of read) out.read.push(await readTable(new Uint8Array(Buffer.from(b64, "base64"))));
process.stdout.write(JSON.stringify(out));
