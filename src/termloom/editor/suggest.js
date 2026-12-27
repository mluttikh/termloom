// Suggest mode: what someone changed on a term's page, as a list of changes a steward can read and termloom
// can apply (edits.js parseLines; KGCL in spirit). One change per line:
//
//   - Name (en): "Pallet"                  set the name in a language ("none": remove that translation)
//   - Definition (nl): "Een platte ..."    the same for the definition and the scope note
//   - Scope note (en): none
//   - Add other name (en): "skid"          add or remove another name, an example or a usage rule
//   - Remove example (en): "A Euro pallet."
//   - Add broader term: "Shipping unit"    by name (or identifier); also related terms
//   - Remove related term: "Container"
//   - Add expert: "@ana-ops"               a GitHub user or team to ask about the term (experts.js)
//   - Add source: "ISO 445:2013"           where the definition comes from: a text, or a web address (a link)
//
// Texts are JSON strings, so quotes and line breaks in them are kept exactly.

export const SEVERAL = "Several changes (listed)"; // the value of "What should change?" for such a list
const ONE = [["labels", "Name"], ["definitions", "Definition"], ["scope", "Scope note"]];
const MANY = [["synonyms", "other name"], ["examples", "example"], ["usage", "usage rule"]];
const REFS = [["broader", "broader term"], ["related", "related term"], ["experts", "expert"], ["sources", "source"]];

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const list = (xs) => {
  const out = [];
  for (const x of xs || []) { const c = clean(x); if (c && !out.some((o) => o.toLowerCase() === c.toLowerCase())) out.push(c); }
  return out;
};
const has = (xs, x) => xs.some((o) => o.toLowerCase() === x.toLowerCase());

/** The values of a term's fields as Suggest mode edits them, from its page's JSON (c/<slug>.json) and the
 * names of its broader and related terms: {labels, definitions, scope: {lang: text}, synonyms, examples,
 * usage: {lang: [text]}, broader, related: [name], experts: [@name], sources: [text or web address]}. */
export function fieldsOf(json, names = {}) {
  const ex = json.examples && !Array.isArray(json.examples) && json.examples.texts ? json.examples.texts : json.examples || {};
  return {
    labels: { ...(json.labels || {}) }, definitions: { ...(json.definitions || {}) }, scope: { ...(json.scope || {}) },
    synonyms: Object.fromEntries(Object.entries(json.synonyms || {}).map(([l, v]) => [l, [...v]])),
    examples: Object.fromEntries(Object.entries(ex).map(([l, v]) => [l, [...v]])),
    usage: Object.fromEntries(Object.entries(json.usage || {}).map(([l, v]) => [l, [...v]])),
    broader: (json.broader || []).map((i) => names[i] || i), related: (json.related || []).map((i) => names[i] || i),
    experts: [...(json.experts || [])],
    sources: (json.sources || []).map((x) => x.words || x.url || x.text),
  };
}

/** The changes from `before` to `after` (both as fieldsOf gives them), as lines; languages in this order. */
export function changeLines(before, after, languages) {
  const out = [];
  const langs = [...languages, ...new Set([...Object.keys(after.labels || {}), ...Object.keys(after.definitions || {})])]
    .filter((l, i, a) => l && a.indexOf(l) === i);
  for (const lang of langs) {
    for (const [key, word] of ONE) {
      const a = clean((before[key] || {})[lang]), b = clean((after[key] || {})[lang]);
      if (a !== b) out.push(`- ${word} (${lang}): ${b ? JSON.stringify(b) : "none"}`);
    }
  }
  for (const [key, word] of MANY) {
    for (const lang of langs) {
      const a = list((before[key] || {})[lang]), b = list((after[key] || {})[lang]);
      for (const x of b) if (!has(a, x)) out.push(`- Add ${word} (${lang}): ${JSON.stringify(x)}`);
      for (const x of a) if (!has(b, x)) out.push(`- Remove ${word} (${lang}): ${JSON.stringify(x)}`);
    }
  }
  for (const [key, word] of REFS) {
    const a = list(before[key]), b = list(after[key]);
    for (const x of b) if (!has(a, x)) out.push(`- Add ${word}: ${JSON.stringify(x)}`);
    for (const x of a) if (!has(b, x)) out.push(`- Remove ${word}: ${JSON.stringify(x)}`);
  }
  return out;
}
