// Unlinked mentions: the other terms (or classes) whose names a definition uses, as Obsidian finds them in
// notes. The page links them (the website and Read mode); the term form offers to link those that aren't
// linked yet as related terms.
//
//   mentionsIn(V, O, text, {lang, kind, self})   [{iri, start, end}] in the text, longest names first,
//                                                 without overlaps; a name's last word may be plural
//   linkMentions(text, mentions, href, esc)       the text as HTML, each one linked once
//
// Pure, without the DOM.

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

/** Names of one kind in one language, by first word: unambiguous names only (one entity each). */
function names(V, O, kind, lang) {
  const memo = (V._mentions ||= { version: -1 });
  if (memo.version !== V.version && memo.version !== V.trying) { memo.version = V.version; memo.byKind = {}; }
  const key = `${kind} ${lang}`;
  if (memo.byKind[key]) return memo.byKind[key];
  const phrases = new Map(); // phrase -> iri, or null when two have it
  const add = (iri, label) => {
    const words = (label || "").toLowerCase().match(WORD) || [];
    if (!words.length || (words.length === 1 && words[0].length < 4)) return; // "Bay", "Lot": too often another word
    const p = words.join(" ");
    phrases.set(p, phrases.has(p) && phrases.get(p) !== iri ? null : iri);
  };
  if (kind === "term") for (const t of V.terms.values()) add(t.iri, V.label(t.iri, lang) || "");
  else for (const i of O.items.values()) if (i.kind === "class") add(i.iri, i.labels[lang] || "");
  const byFirst = new Map();
  for (const [p, iri] of phrases) {
    if (!iri) continue;
    const words = p.split(" ");
    (byFirst.get(words[0]) || byFirst.set(words[0], []).get(words[0])).push({ words, iri });
  }
  for (const list of byFirst.values()) list.sort((a, b) => b.words.length - a.words.length);
  return (memo.byKind[key] = byFirst);
}

/** The names of other terms (kind "term") or classes ("class") in `text`: [{iri, start, end}], in order. */
export function mentionsIn(V, O, text, { lang = V.s.defaultLanguage, kind = "term", self = "" } = {}) {
  if (!text) return [];
  const index = names(V, O, kind, lang);
  const words = [...text.matchAll(WORD)].map((m) => ({ w: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length }));
  const out = [];
  for (let i = 0; i < words.length;) {
    let hit = null;
    const w0 = words[i].w; // a plural: "vehicles" (Vehicle), "boxes" (Box)
    for (const c of index.get(w0) || (w0.endsWith("s") && index.get(w0.slice(0, -1))) || (w0.endsWith("es") && index.get(w0.slice(0, -2))) || []) {
      if (i + c.words.length > words.length) continue;
      let ok = true;
      for (let j = 0; j < c.words.length && ok; j++) {
        const w = words[i + j].w, want = c.words[j];
        ok = w === want || (j === c.words.length - 1 && (w === want + "s" || w === want + "es"));
      }
      if (ok) { hit = c; break; }
    }
    if (hit && hit.iri !== self) {
      out.push({ iri: hit.iri, start: words[i].start, end: words[i + hit.words.length - 1].end });
      i += hit.words.length;
    } else i += hit ? hit.words.length : 1;
  }
  return out;
}

/** `text` as HTML with the first mention of each entity linked: `href(iri)` its address (none: not linked),
 * `esc` escapes text for HTML. */
export function linkMentions(text, mentions, href, esc) {
  let html = "", at = 0;
  const seen = new Set();
  for (const m of mentions) {
    const url = !seen.has(m.iri) && href(m.iri);
    if (!url) continue;
    seen.add(m.iri);
    html += esc(text.slice(at, m.start)) + `<a class="mention" href="${esc(url)}">${esc(text.slice(m.start, m.end))}</a>`;
    at = m.end;
  }
  return html + esc(text.slice(at));
}
