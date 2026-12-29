// A sheet of terms (sheet.js) as a file: Excel (.xlsx) or CSV, written and read in the browser. Python has its own
// (spreadsheet.py), and tests/test_spreadsheet.py has each read what the other wrote.
import { VERSION } from "./sheet.js";

// -- CSV ------------------------------------------------------------------------------------------------

// A spreadsheet runs a cell that starts with one of these as a formula. A ' before it makes it text; a text that
// starts so itself gets one more, so that reading a file back gives exactly what was written. As spreadsheet.py.
const FORMULA = /^'*[=+\-@\t\r]/;
const plainCell = (v) => (v.startsWith("'") && FORMULA.test(v) ? v.slice(1) : v);

export function toCsv(sheet) {
  const q = (text) => {
    const v = FORMULA.test(text) ? `'${text}` : text;
    return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return "﻿" + [sheet.columns, ...sheet.rows].map((r) => r.map(q).join(",")).join("\r\n") + "\r\n";
}

/** The rows of a CSV text. `delim`: what stands between the cells (default: whichever its first line has most). */
export function parseCsv(text, delim = "") {
  text = text.replace(/^﻿/, "");
  const firstLine = text.split("\n", 1)[0];
  const count = (c) => firstLine.split(c).length - 1;
  delim ||= [",", ";", "\t"].reduce((a, b) => (count(b) > count(a) ? b : a));
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell) quoted = true; // only at the start: 19" rack is a text
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map(plainCell));
}

// -- Excel (.xlsx): a zip of XML files --------------------------------------------------------------

const enc = new TextEncoder();
const dec = new TextDecoder();
let crcTable = null;
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip file of `files` ({name: text}), stored without compression. */
function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  const u16 = (v) => [v & 0xff, (v >>> 8) & 0xff];
  const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
  const DOS_DATE = ((2020 - 1980) << 9) | (1 << 5) | 1; // 1 January 2020, as Python writes it
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = enc.encode(name);
    const data = enc.encode(text);
    const crc = crc32(data);
    const common = [...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(DOS_DATE), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nameBytes.length), ...u16(0)];
    const local = new Uint8Array([...u32(0x04034b50), ...common, ...nameBytes]);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...nameBytes]));
    parts.push(local, data);
    offset += local.length + data.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(central.length), ...u16(central.length), ...u32(size), ...u32(offset), ...u16(0)]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

/** The files in a zip: {name: Uint8Array}. */
async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("This is not an Excel workbook (.xlsx) or CSV file.");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out = {};
  for (let i = 0; i < count; i++) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + size);
    if (method === 0) out[name] = raw;
    else if (method === 8) out[name] = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const xmlEscape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const xmlUnescape = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
    : { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[e.toLowerCase()]);
const attr = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? xmlUnescape(m[1]) : null; };

function colName(n) {
  let s = "";
  for (n += 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const colIndex = (ref) => [...ref.match(/^[A-Z]+/)[0]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

const WIDTHS = { id: 18, label: 24, synonyms: 24, search_names: 20, definition: 60, examples: 40, scope_note: 40, usage_rules: 60, codes: 22, broader: 22, related: 22, status: 12, replaced_by: 18, see_also: 30, experts: 22, note: 40, history_note: 40, editorial_note: 40, sources: 40, groups: 24, exact_match: 30, close_match: 30, broad_match: 30, narrow_match: 30, related_match: 30, module: 14, [VERSION]: 10 };
const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1">' +
  '<alignment vertical="top" wrapText="1"/></xf></cellXfs>' +
  "</styleSheet>";
const XML_BAD = /[\x00-\x08\x0b\x0c\x0e-\x1f]/g;

function sheetXml(rows, widths) {
  const out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
    "<cols>" + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("") + "</cols><sheetData>"];
  rows.forEach((row, r) => {
    const cells = row.map((value, c) => (value === "" ? "" :
      `<c r="${colName(c)}${r + 1}" t="inlineStr" s="${r === 0 ? 1 : 2}"><is><t xml:space="preserve">${xmlEscape(value.replace(XML_BAD, ""))}</t></is></c>`)).join("");
    out.push(`<row r="${r + 1}">${cells}</row>`);
  });
  out.push("</sheetData></worksheet>");
  return out.join("");
}

/** An Excel workbook (bytes) with the terms and an 'About' sheet; the same files as spreadsheet.write_xlsx. */
export function writeXlsx(sheet, about = null) {
  const title = (sheet.title.replace(/[[\]:*?/\\]/g, " ").trim() || "Terms").slice(0, 31);
  const sheets = [[title, [sheet.columns, ...sheet.rows], sheet.columns.map((c) => WIDTHS[c.split("@")[0]] || 20)]];
  if (about) sheets.push(["About", about, [18, 100]]);
  const ws = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const files = {
    "[Content_Types].xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
      "</Types>",
    "_rels/.rels": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      `<Relationship Id="rId1" Type="${ws}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${ws}"><sheets>` +
      sheets.map(([name], i) => `<sheet name="${xmlEscape(name).replace(/"/g, "&quot;")}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") + "</sheets></workbook>",
    "xl/_rels/workbook.xml.rels": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ws}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
      `<Relationship Id="rId${sheets.length + 1}" Type="${ws}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": STYLES,
  };
  sheets.forEach(([, rows, widths], i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(rows, widths); });
  return zip(files);
}

/** The cells of the first sheet of an Excel workbook, as text. */
export async function readXlsx(bytes) {
  const files = await unzip(bytes);
  const text = (name) => { if (!files[name]) throw new Error(`This Excel file has no ${name}.`); return dec.decode(files[name]); };
  const workbook = text("xl/workbook.xml");
  const first = /<(?:\w+:)?sheet\b[^>]*>/.exec(workbook);
  if (!first) throw new Error("This Excel file has no sheets.");
  const rid = attr(first[0], "r:id") || attr(first[0], "[\\w]+:id");
  const rel = [...text("xl/_rels/workbook.xml.rels").matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)].map((m) => m[0]).find((t) => attr(t, "Id") === rid);
  const target = attr(rel, "Target");
  const path = target.startsWith("/") ? target.slice(1) : "xl/" + target;
  const runs = (xml) => [...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "").matchAll(/<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g)].map((m) => xmlUnescape(m[1] || "")).join("");
  const shared = files["xl/sharedStrings.xml"] ? [...text("xl/sharedStrings.xml").matchAll(/<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => runs(m[1])) : [];
  const rows = [];
  for (const rm of text(path).matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const r = Number(attr(rm[1], "r")) || rows.length + 1;
    while (rows.length < r) rows.push([]);
    const cells = rows[r - 1];
    let n = 0;
    for (const cm of (rm[2] || "").matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = attr(cm[1], "r");
      const col = ref ? colIndex(ref) : n;
      n = col + 1;
      const kind = attr(cm[1], "t") || "n";
      const body = cm[2] || "";
      let value;
      if (kind === "inlineStr") value = runs(body);
      else {
        const v = /<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body);
        value = v ? xmlUnescape(v[1]) : "";
        if (kind === "s" && value) value = shared[Number(value)];
        else if (kind === "b") value = value === "1" ? "TRUE" : "FALSE";
        else if (kind === "n" && /^-?\d+\.0+$/.test(value)) value = value.split(".")[0];
      }
      while (cells.length <= col) cells.push("");
      cells[col] = value;
    }
  }
  return rows;
}

/** The rows of a text that somebody pasted: cells copied from a spreadsheet (with tabs between them), a CSV text, or one
 * name on each line, which may have a comma in it.
 * @param {string} text @param {(cells: string[]) => boolean} isHeading whether these are names of columns */
export function readPasted(text, isHeading) {
  if (text.includes("\t")) return parseCsv(text, "\t");
  const table = parseCsv(text);
  return table.length && isHeading(table[0]) ? table : text.split(/\r?\n/).map((line) => [line.trim()]);
}

/** The table in a file the person picked: an Excel workbook or a CSV file. */
export async function readTable(bytes) {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readXlsx(bytes);
  return parseCsv(dec.decode(bytes));
}
