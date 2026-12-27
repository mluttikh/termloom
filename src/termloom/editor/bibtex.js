// Reading BibTeX and BibLaTeX (sourceimport.js): entries with their fields as text, without the signs of LaTeX. Pure.
//
//   readBibtex(text)  {entries: [{type, key, fields: {name: raw text}}], problems: [text]}
//   words(raw)        the text as people read it: "Universit{\"a}t \& co" is "Universität & co"
//   address(raw)      a web address or DOI, which LaTeX takes as it is
//   names(raw)        the people of an author field: "Family, Given"; an organisation in braces keeps its words: {literal}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function readBibtex(text) {
  const entries = [], problems = [], strings = new Map(MONTHS.map((m) => [m, m]));
  let at = 0;
  const space = () => { while (/[\s,]/.test(text[at] || "")) at++; };
  const word = () => { const m = /^[^\s"#%'(),={}]+/.exec(text.slice(at, at + 200)); at += m ? m[0].length : 0; return m ? m[0] : ""; };
  /** The text up to the sign that closes it: braces within it come in pairs. */
  const until = (close) => {
    const from = at;
    for (let depth = 0; at < text.length; at++) {
      const c = text[at];
      if (c === "\\") at++;
      else if (!depth && c === close) return text.slice(from, at++);
      else if (c === "{") depth++;
      else if (c === "}") depth--;
    }
    throw new Error("a { or \" that isn't closed");
  };
  const value = () => {
    let out = "";
    for (;;) {
      while (/\s/.test(text[at] || "")) at++;
      const c = text[at];
      if (c === "{" || c === '"') { at++; out += until(c === "{" ? "}" : '"'); }
      else { const w = word(); if (!w) throw new Error("a field without a value"); out += strings.get(w.toLowerCase()) ?? w; }
      while (/\s/.test(text[at] || "")) at++;
      if (text[at] !== "#") return out;
      at++;
    }
  };
  for (;;) {
    const start = /@\s*([a-z]+)\s*([{(])/gi;
    start.lastIndex = at;
    const m = start.exec(text);
    if (!m) break;
    at = start.lastIndex;
    const type = m[1].toLowerCase(), close = m[2] === "{" ? "}" : ")";
    let key = "";
    try {
      if (type === "comment" || type === "preamble") { until(close); continue; }
      if (type !== "string") { while (/\s/.test(text[at] || "")) at++; key = /^[^\s,{}]*/.exec(text.slice(at, at + 300))[0]; at += key.length; }
      const fields = {};
      for (space(); text[at] !== close; space()) {
        const name = word().toLowerCase();
        while (/\s/.test(text[at] || "")) at++;
        if (!name || text[at] !== "=") throw new Error(name ? `no = after ${name}` : at < text.length ? "a sign that doesn't belong there" : "no end");
        at++;
        const v = value();
        if (type === "string") strings.set(name, v);
        else if (!Object.hasOwn(fields, name)) fields[name] = v;
      }
      at++;
      if (type !== "string") entries.push({ type, key, fields });
    } catch (e) {
      problems.push(`${key || `@${type}`}, line ${text.slice(0, m.index).split("\n").length}: ${e.message}`);
      const next = text.slice(m.index + 1).search(/\n\s*@\s*[a-z]+\s*[{(]/i);
      at = next < 0 ? text.length : m.index + 1 + next;
    }
  }
  // what an entry leaves to the book or proceedings it is in
  const byKey = new Map(entries.map((e) => [e.key.toLowerCase(), e]));
  for (const e of entries) {
    const whole = e.fields.crossref && byKey.get(e.fields.crossref.trim().toLowerCase());
    if (!whole || whole === e) continue;
    for (const [k, v] of Object.entries(whole.fields)) {
      const name = k === "title" ? "booktitle" : k;
      if (!["crossref", "author", "url", "doi", "pages", "abstract", "note"].includes(k) && !Object.hasOwn(e.fields, name)) e.fields[name] = v;
    }
  }
  return { entries, problems };
}

const ACCENTS = { "`": "\u0300", "'": "\u0301", "^": "\u0302", "~": "\u0303", "=": "\u0304", u: "\u0306", ".": "\u0307", '"': "\u0308", r: "\u030a", H: "\u030b", v: "\u030c", d: "\u0323", c: "\u0327", k: "\u0328" };
const SIGNS = { ss: "ß", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", aa: "å", AA: "Å", o: "ø", O: "Ø", l: "ł", L: "Ł", i: "i", j: "j", dh: "ð", th: "þ", textendash: "–", textemdash: "—", textquoteright: "’", textquoteleft: "‘",
  textquotedblleft: "“", textquotedblright: "”", textregistered: "®", texttrademark: "™", textdegree: "°", ldots: "…", dots: "…", textellipsis: "…", textunderscore: "_", textasciitilde: "~", textasciicircum: "^", euro: "€", texteuro: "€", pounds: "£", S: "§", copyright: "©",
  times: "×", guillemotleft: "«", guillemotright: "»", LaTeX: "LaTeX", TeX: "TeX", BibTeX: "BibTeX", textbackslash: "\ue000", textbraceleft: "\ue001", textbraceright: "\ue002", "{": "\ue001", "}": "\ue002" };

export function words(raw) {
  return String(raw).replace(/[\ue000-\ue002]/g, "").replace(/\\\\/g, " ")
    .replace(/\\href\s*\{[^{}]*\}/g, "")
    .replace(/\\([`'^~=."]|[urHvdck](?![a-zA-Z]))\s*(?:\{\s*(\\[ij]\b\s*|\p{L})?\s*\}|(\\[ij](?![a-zA-Z])\s*|\p{L}))/gu, (all, a, x = "", y = "") => { const l = (x || y).replace("\\", "").trim(); return l ? (l + ACCENTS[a]).normalize("NFC") : ""; })
    .replace(/\\([a-zA-Z]+|[{}])(?:\{\}|(?<=[a-zA-Z])\s+)?/g, (all, name) => SIGNS[name] ?? "")
    .replace(/\\([^a-zA-Z])/g, "$1").replace(/(?<!\\)~/g, (c, i, s) => (s[i - 1] === "\\" ? c : " "))
    .replace(/---/g, "—").replace(/--/g, "–").replace(/``/g, "“").replace(/''/g, "”").replace(/\$([^$]*)\$/g, "$1").replace(/[{}]/g, "")
    .replace(/\ue000/g, "\\").replace(/\ue001/g, "{").replace(/\ue002/g, "}").replace(/\s+/g, " ").trim();
}
export const address = (raw) => String(raw).replace(/^\s*\\url\s*\{(.*)\}\s*$/s, "$1").replace(/\\([_%&#~{}$])/g, "$1").replace(/[{}\s]/g, "");

/** Cut at a separator outside braces. */
function cut(text, at) {
  const out = [""];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const m = !depth && at.exec(text.slice(i, i + 12));
    if (m) { out.push(""); i += m[0].length - 1; continue; }
    if (text[i] === "\\") { out[out.length - 1] += text[i] + (text[i + 1] ?? ""); i++; continue; }
    if (text[i] === "{") depth++; else if (text[i] === "}") depth--;
    out[out.length - 1] += text[i];
  }
  return out.map((x) => x.trim());
}
/** @returns {{family?: string, given?: string, literal?: string}[]} */
export function names(raw) {
  return cut(String(raw).replace(/\s+/g, " "), /^ and (?=\S)/i).filter((n) => n && n.toLowerCase() !== "others").map((n) => {
    if (/^\{(?:[^{}]|\{[^{}]*\})*\}$/.test(n)) return { literal: words(n) };
    const parts = cut(n, /^,/);
    if (parts.length > 1) return { family: words(parts[0]) + (parts.length > 2 ? ` ${words(parts[1])}` : ""), given: words(parts.slice(parts.length > 2 ? 2 : 1).join(" ")) };
    const all = cut(n, /^ /).filter(Boolean), von = all.findIndex((w, i) => i > 0 && i < all.length - 1 && /^\p{Ll}/u.test(words(w)) && !w.startsWith("{"));
    const from = von > 0 ? von : all.length - 1;
    return from > 0 ? { family: all.slice(from).map(words).join(" "), given: all.slice(0, from).map(words).join(" ") } : { literal: words(n) };
  });
}
