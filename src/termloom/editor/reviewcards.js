// Review cards: the vocabulary as yes/no questions for experts, in review campaigns (reviews/<id>.yaml with
// `cards: true`). Experts check faster than they write: "Is a Pallet a kind of Shipping unit?" For each
// term, in this order:
//   inferred    the classes its class is a kind of only through rules, domains and ranges (termloom's
//               reasoner, el.js), the most specific ones: where surprises hide, so first ("Is every ...?")
//   broader     its broader terms ("Is a Pallet a kind of Shipping unit?")
//   overlap     the classes its class never overlaps with ("Can something be both a Pallet and a Container?")
//   definition  its definition ("Does the definition say what you mean by Pallet?")
//   usage       each of its usage rules, at most 3 ("Is this how we use Pallet: "Count pallets, not ...?"?");
//               the rule is in the question, so each rule has its own verdict
// Each card says which answer agrees with the vocabulary (`expect`): an answer that agrees counts as
// "Looks good", one that doesn't as "Needs a change" (reviews.py).

import { NS, compareStrings } from "./turtle.js";
import { classIndex } from "./ontology.js";
import { Reasoner } from "./el.js";

const MAX = 3; // cards of one kind, per class
// "an" before a vowel sound: "an Asset", "a Euro pallet", "a Unit", "an Hour"
const an = (n) => ((/^[aeiou]/i.test(n) && !/^(eu|uni|use|usu|uti|one|once)/i.test(n)) || /^(hour|honest|heir)/i.test(n) ? "an " : "a ") + n;
const isIri = (x) => x && x.t === "iri";
const CLASS_TYPES = [NS.owl + "Class", NS.rdfs + "Class"];

function text(g, node, pred, lang) {
  const all = g.objects(node, pred).filter((o) => o.t === "lit");
  return (all.find((o) => o.lang === lang) || all.find((o) => !o.lang) || all[0] || {}).v || "";
}

/** {termIri: [{id, kind, question, expect, text, why}]} for the given terms. `name(iri)` gives a name. */
export function reviewCards(g, terms, { name, lang = "en" }) {
  const k = classIndex(g);
  let r = null;
  const reasoner = () => r || (r = g.memo("reasoner", () => new Reasoner(g, { name })));
  const out = {};
  for (const t of terms) {
    const node = { t: "iri", v: t };
    const cards = [];
    const classes = g.subjects(NS.dcterms + "subject", node)
      .filter((c) => isIri(c) && g.objects(c, NS.rdf + "type").some((x) => CLASS_TYPES.includes(x.v)))
      .map((c) => c.v).sort(compareStrings);
    const overlaps = [];
    for (const c of classes) {
      const rs = reasoner();
      if (rs.never(c)) continue; // a problem the checks report: not a question for experts
      const told = new Set(k.up(c));
      const implied = new Set([...told].filter((x) => x !== c).flatMap((x) => [...rs.superclasses(x)]));
      let found = [...rs.superclasses(c)].filter((s) => !told.has(s) && !implied.has(s));
      found = found.filter((s) => !found.some((o) => o !== s && rs.superclasses(o).has(s))).sort(compareStrings);
      for (const s of found.slice(0, MAX)) {
        cards.push({ id: `inferred:${s}`, kind: "inferred", question: `Is every ${name(c)} ${an(name(s))}?`, expect: "yes",
          text: "termloom works this out from:", why: rs.why(c, s) });
      }
      const apart = new Set();
      for (const x of k.up(c)) for (const d of k.disjoint.get(x) || []) apart.add(d);
      for (const d of [...apart].sort(compareStrings).slice(0, MAX)) {
        overlaps.push({ id: `overlap:${d}`, kind: "overlap", question: `Can something be both ${an(name(c))} and ${an(name(d))}?`, expect: "no" });
      }
    }
    for (const b of g.objects(node, NS.skos + "broader").filter(isIri).map((b) => b.v).sort(compareStrings)) {
      cards.push({ id: `broader:${b}`, kind: "broader", question: `Is ${an(name(t))} a kind of ${name(b)}?`, expect: "yes" });
    }
    cards.push(...overlaps);
    const def = text(g, node, NS.skos + "definition", lang);
    if (def) cards.push({ id: "definition", kind: "definition", question: `Does the definition say what you mean by ${name(t)}?`, expect: "yes", text: def });
    const rules = g.objects(node, NS.cmnsav + "usageNote").filter((o) => o.t === "lit" && (o.lang || lang) === lang).map((o) => o.v.replace(/\s+/g, " ").trim()).sort(compareStrings);
    for (const [i, rule] of rules.slice(0, MAX).entries()) {
      cards.push({ id: `usage:${i}`, kind: "usage", question: `Is this how we use ${name(t)}: "${rule}"?`, expect: "yes",
        text: "AI assistants are told this usage rule." });
    }
    out[t] = cards;
  }
  return out;
}
