// Finding terms, classes and properties by what someone types: their names and other names, their
// identifiers and their definitions, with room for a typo. Used by the Finder (⌘K) and the sidebar search.
// A candidate's last names may be search-only names (skos:hiddenLabel): found by, never shown; a hit through
// one says so, and a name that is shown wins a tie.
//
// Each candidate gets a tier; lower is better, and within a tier shorter names come first:
//   0 the name, exactly          3 a name contains the text         6 every word is in the definition
//   1 a name starts with it      4 the identifier contains it
//   2 every word starts a word   5 every word is in a name, give or take a typo
// Tiers 0–4 are tried on every candidate first; the slower 5 and 6 only when those don't find enough.

const NON_ASCII = /[^\x00-\x7f]/;
const MARKS = /\p{M}/gu;

/** Lower case, without accents: "Réception" -> "reception". */
export function normalize(s) {
  const l = s.toLowerCase();
  return NON_ASCII.test(l) ? l.normalize("NFD").replace(MARKS, "") : l;
}

const WORD_SPLIT = /[^\p{L}\p{N}]+/u;
/** The words of a text (letters and digits). */
export const words = (s) => s.split(WORD_SPLIT).filter(Boolean);

/** Whether `a` and `b` differ by at most `k` edits (insert, delete, change, swap two letters). */
let rows = [new Int32Array(64), new Int32Array(64), new Int32Array(64)];
export function within(a, b, k) {
  if (Math.abs(a.length - b.length) > k) return false;
  if (a === b) return true;
  const n = b.length;
  if (n + 1 > rows[0].length) rows = rows.map(() => new Int32Array(n + 1));
  let [prev2, prev, cur] = rows;
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let best = i;
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const bj = b.charCodeAt(j - 1);
      let d = prev[j - 1] + (ai === bj ? 0 : 1);
      if (prev[j] + 1 < d) d = prev[j] + 1;
      if (cur[j - 1] + 1 < d) d = cur[j - 1] + 1;
      if (i > 1 && j > 1 && ai === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === bj && prev2[j - 2] + 1 < d) d = prev2[j - 2] + 1;
      cur[j] = d;
      if (d < best) best = d;
    }
    if (best > k) return false;
    [prev2, prev, cur] = [prev, cur, prev2];
  }
  return prev[n] <= k;
}

/** How many typos a word of this length may have. */
const allowed = (w) => (w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0);

/** A typed word matches a word of a name: it starts it, or is it with a typo (or starts it, with a typo). */
function fuzzyWord(q, w) {
  if (w.startsWith(q)) return true;
  const k = allowed(q);
  if (!k) return false;
  return within(q, w, k) || (w.length > q.length && within(q, w.slice(0, q.length), k));
}

/**
 * A candidate, prepared for matching: its names (the first is its own name), identifier and definition,
 * with the names and identifier in lower case without accents. Names from `searchFrom` on are search-only.
 * Kept per `owner` object (a term or an item): a save makes a new one, so what is kept is never out of
 * date. A name already in lower case is kept once.
 */
const prepared = new WeakMap();
function prepare(owner, names, id, definition, searchFrom = names.length) {
  const norm = names.map(normalize);
  const p = { names, norm: norm.every((n, i) => n === names[i]) ? names : norm, id: normalize(id || ""), definition: definition || "", searchFrom };
  if (owner) prepared.set(owner, p);
  return p;
}
/** A match through name `n` of `p`: [tier, via] or, through a search-only name, [tier, via, true]. */
const through = (p, n, tier) => (n >= p.searchFrom ? [tier, p.names[n], true] : [tier, n ? p.names[n] : null]);
/** The prepared candidate of `owner`, made with `describe(owner)` -> [names, id, definition, searchFrom] the
 * first time. */
function preparedFor(owner, describe) {
  return prepared.get(owner) || prepare(owner, ...describe(owner));
}

/** A query, prepared once for many candidates. */
export class Query {
  constructor(text) {
    this.text = normalize(text.trim());
    this.words = words(this.text);
    // For the typo tier: the words that must match exactly first, as they rule a candidate out quickest.
    this.fuzzy = [...this.words].sort((x, y) => allowed(x) - allowed(y) || y.length - x.length);
    this.typos = this.words.some((w) => allowed(w) > 0);
    this.inDefinition = this.words.some((w) => w.length >= 3); // "of" alone would match nearly every definition
  }
  get empty() { return !this.text; }

  /** The tier of a candidate by its names (the first is its own name; those from `searchFrom` on
   * search-only), identifier and definition, and the text it matched when that isn't the name: [tier, via],
   * [tier, via, true] through a search-only name, or null. `deep` tries the slow tiers too. */
  match(names, id = "", definition = "", deep = false, searchFrom = names.length) {
    const p = prepare(null, names, id, definition, searchFrom);
    return this.quick(p) || (deep ? this.slow(p) : null);
  }

  /** Tiers 0–4. */
  quick(p) {
    const q = this.text;
    let best = 9, at = -1;
    for (let n = 0; n < p.norm.length; n++) {
      const s = p.norm[n];
      if (!s.includes(this.words[0] || q)) continue; // every tier below needs the first word in the name
      const t = s === q ? 0 : s.startsWith(q) ? 1 : this.wordStarts(s) ? 2 : s.includes(q) ? 3 : 9;
      if (t < best) { best = t; at = n; }
      if (best === 0) break;
    }
    if (best > 4 && p.id && p.id.includes(q)) return [4, p.id];
    return best < 9 ? through(p, at, best) : null;
  }

  /** Tiers 5 (typos) and 6 (the definition). */
  slow(p) {
    if (this.typos) {
      for (let n = 0; n < p.norm.length; n++) {
        const ws = words(p.norm[n]);
        if (this.fuzzy.every((w) => ws.some((x) => fuzzyWord(w, x)))) return through(p, n, 5);
      }
    }
    if (p.definition && this.inDefinition) {
      const d = normalize(p.definition);
      if (this.words.every((w) => d.includes(w))) return [6, p.definition];
    }
    return null;
  }

  wordStarts(s) {
    if (this.words.length < 2 && !s.includes(" ")) return false;
    const ws = words(s);
    return this.words.every((w) => ws.some((x) => x.startsWith(w)));
  }
}

/**
 * The best candidates for `text`: `candidates` gives [key, names, id, definition, searchFrom] for each, or
 * [key, owner, describe] to keep the prepared candidate with object `owner` (describe(owner) gives [names,
 * id, definition, searchFrom]); `searchFrom` is where the search-only names start (none when left out).
 * `nameOf(key)` is the name to sort by within a tier. Returns [{key, tier, via, searchOnly}], at most `limit`;
 * searchOnly is true for a hit through a search-only name.
 */
export function rank(text, candidates, nameOf, limit = 30) {
  const q = new Query(text);
  if (q.empty) return [];
  const all = [];
  const hits = [];
  for (const c of candidates) {
    const key = c[0];
    const p = typeof c[2] === "function" ? preparedFor(c[1], c[2]) : prepare(null, c[1], c[2], c[3], c[4]);
    const m = q.quick(p);
    if (m) hits.push(hit(key, m));
    else all.push([key, p]);
  }
  if (hits.length < limit) {
    for (const [key, p] of all) {
      const m = q.slow(p);
      if (m) hits.push(hit(key, m));
    }
  }
  // Within a tier, shorter names first (they are closer to what was typed), then by name.
  const names = new Map(hits.map((x) => [x.key, normalize(nameOf(x.key))]));
  const cmp = (a, b) => { const x = names.get(a.key), y = names.get(b.key); return x.length - y.length || (x < y ? -1 : x > y ? 1 : 0); };
  hits.sort((a, b) => a.tier - b.tier || (a.tier < 6 ? cmp(a, b) : 0) || cmp(a, b));
  return hits.slice(0, limit);
}

const hit = (key, m) => (m[2] ? { key, tier: m[0], via: m[1], searchOnly: true } : { key, tier: m[0], via: m[1] });

/** Why a hit was found, for showing under it: "other name: skid", "search-only name: palet", "in the
 * definition", ... */
export function reason(hit) {
  if (hit.searchOnly) return `search-only name: ${hit.via}`;
  if (!hit.via) return "";
  if (hit.tier === 6) return "in the definition";
  if (hit.tier === 4) return `identifier ${hit.via}`;
  return `other name: ${hit.via}`;
}
