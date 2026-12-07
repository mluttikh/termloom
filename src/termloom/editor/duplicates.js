// The near-duplicate guard: before a new term or class is made, the ones whose names or other names are
// nearly the same: the same words in another order or another form (singular, plural, case, accents,
// punctuation), or spelled one or two letters differently. The exact same name in the same module is an
// error of the form's own checks; this finds what those miss.
//
//   nameKey(text)                       the words of a name, normalised and sorted: "shipping container"
//   similarNames(V, O, names, options)  [{iri, name, module, kind, matched, why}], closest first
//
// Pure, without the DOM.

const SMALL = new Set(["a", "an", "the", "of", "for", "to", "in", "on", "by", "and", "or", "de", "het", "een", "van", "voor"]);

/** One word without its plural ending: pallets -> pallet, boxes -> box, deliveries -> delivery. */
function singular(w) {
  if (w.length <= 3) return w;
  if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + "y";
  if (/(ss|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (/(ss|us|is)$/.test(w)) return w;
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}

function words(text) {
  return String(text || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .split(/[^a-z0-9]+/).filter((w) => w && !SMALL.has(w)).map(singular);
}

/** The words of a name, normalised and sorted, so that "Containers, shipping" and "Shipping container"
 * have the same key. */
export function nameKey(text) {
  return words(text).sort().join(" ");
}

/** The edit distance of a and b if it is at most k (letters added, removed, changed or swapped), else k + 1. */
function within(a, b, k) {
  if (Math.abs(a.length - b.length) > k) return k + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      cur.push(d);
      if (d < best) best = d;
    }
    if (best > k) return k + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}
const allowed = (key) => (key.length >= 10 ? 2 : key.length >= 5 ? 1 : 0);

/** Every name and other name of the project's terms and classes, by key (kept until the files change),
 * as columns: few objects, for memory at 20,000 terms. */
function index(V, O) {
  if (V._names && V._names.version === V.version) return V._names;
  const keys = [], iris = [], texts = [], modules = [], flags = []; // flags: 1 a class, 2 another name
  const add = (iri, text, isClass, module, synonym) => {
    const key = nameKey(text);
    if (!key) return;
    keys.push(key); iris.push(iri); texts.push(text); modules.push(module); flags.push((isClass ? 1 : 0) | (synonym ? 2 : 0));
  };
  const ALT = "http://www.w3.org/2004/02/skos/core#altLabel";
  for (const t of V.terms.values()) {
    for (const l of V.s.languages) {
      const n = V.label(t.iri, l);
      if (n) add(t.iri, n, false, t.module, false);
    }
    const f = V.files.get(t.path);
    for (const [s, p, o] of f ? f.triples : []) if (s.v === t.iri && p.v === ALT && o.t === "lit") add(t.iri, o.v, false, t.module, true);
  }
  if (O) {
    for (const i of O.items.values()) {
      if (i.kind !== "class") continue;
      for (const n of Object.values(i.labels || {})) if (n) add(i.iri, n, true, i.module, false);
      for (const o of O.g.objects({ t: "iri", v: i.iri }, ALT)) if (o.t === "lit") add(i.iri, o.v, true, i.module, true);
    }
  }
  const first = new Map(), next = new Int32Array(keys.length).fill(-1); // entries with the same key, chained
  for (let k = keys.length - 1; k >= 0; k--) {
    if (first.has(keys[k])) next[k] = first.get(keys[k]);
    first.set(keys[k], k);
  }
  V._names = { version: V.version, keys, iris, texts, modules, flags: Uint8Array.from(flags), first, next };
  return V._names;
}

/**
 * The terms (kind "term") or classes (kind "class") whose names or other names are nearly `names` (the new
 * one's names, in any language): [{iri, name, module, kind, matched, why}], at most `limit`, those with the
 * same words first. `exclude`: IRIs to leave out (the one being made, when it is saved already);
 * `module` and `sameModuleExact: false` leave out the exact same name in that module, which the form's
 * checks report already.
 */
/** The terms whose name (in any language, not another name) is `text`, case ignored: through the same index. */
export function termsNamed(V, O, text) {
  const X = index(V, O);
  const exact = text.trim().toLowerCase();
  const out = new Set();
  const key = nameKey(exact);
  for (let k = X.first.has(key) ? X.first.get(key) : -1; k >= 0; k = X.next[k]) {
    if (!X.flags[k] && X.texts[k].trim().toLowerCase() === exact) out.add(X.iris[k]);
  }
  return out;
}

export function similarNames(V, O, names, { kind = "term", exclude = [], module = "", limit = 5 } = {}) {
  const X = index(V, O);
  const skip = new Set(exclude);
  const want = kind === "class" ? 1 : 0;
  const found = new Map();
  const note = (k, rank, why) => {
    if ((X.flags[k] & 1) !== want || skip.has(X.iris[k])) return;
    const was = found.get(X.iris[k]);
    if (!was || rank < was.rank) found.set(X.iris[k], { k, rank, why });
  };
  for (const text of names.filter(Boolean)) {
    const key = nameKey(text);
    if (!key) continue;
    const exact = String(text).trim().toLowerCase();
    for (let k = X.first.has(key) ? X.first.get(key) : -1; k >= 0; k = X.next[k]) {
      const synonym = (X.flags[k] & 2) !== 0, same = X.texts[k].trim().toLowerCase() === exact;
      if (!synonym && same && X.modules[k] === module) continue; // the form's own check
      note(k, synonym ? 1 : 0, synonym ? `"${X.texts[k]}" is another name of it` : same ? "the same name" : `the same words: "${X.texts[k]}"`);
    }
    const d = allowed(key);
    if (!d) continue;
    for (let k = 0; k < X.keys.length; k++) {
      const other = X.keys[k];
      if (Math.abs(other.length - key.length) > d || other === key || (X.flags[k] & 1) !== want) continue;
      if (within(key, other, d) <= d) note(k, 2, `spelled almost the same: "${X.texts[k]}"`);
    }
  }
  const name = (v) => (kind === "term" ? V.label(v) : O.name(v));
  return [...found.values()].sort((a, b) => a.rank - b.rank || name(X.iris[a.k]).localeCompare(name(X.iris[b.k]))).slice(0, limit)
    .map(({ k, why }) => ({ iri: X.iris[k], name: name(X.iris[k]), module: X.modules[k], kind, matched: X.texts[k], why }));
}
