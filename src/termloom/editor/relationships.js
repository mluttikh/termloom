// Relationships: how many things each side of an object property can have, said in words ("Each Shipment links
// to at most one Carrier; each Carrier is linked from any number of Shipments": many-to-one), and whether the data
// that binds a foreign key to the property agrees.
//
// What the ontology says about how many comes from standard OWL only: a functional property (at most one value),
// an inverse-functional one (identifies), owl:inverseOf (the other direction's characteristics count too), and the
// rules of the classes on each side and of their broader classes ("has shipper: exactly 1 Shipper"; a rule on
// the other direction, "inverse has shipper", counts for the reverse side). A rule about a narrower kind of value
// limits only those values, so a "max" counts only when every value is of its kind.
//
// A foreign key in a binding manifest (data.py `joins`: a column that holds one key of another table) means one
// thing on its row's side: a row has at most one. So the data is many-to-one; when the property it is bound to
// lets a thing have more, the data keeps only one of them, or the ontology says too little (rule data-cardinality).
// When the rows' classes don't fit the property's domain and range (rule data-relationship), the column
// is bound to the wrong property, or to the property of the other direction.
//
//   bound(g, prop, {from, to, reverse, over})    {min, max}: how many `to`s one `from` has through prop (max null: no limit)
//   relationship(g, prop, over)                  {from, to, forward, reverse, shape} for its domain and range, or null
//   relationshipText(rel, name)                  "Each Shipment links to at most one Carrier; each Carrier is linked from …"
//   relationshipShort(rel, name)                 "at most one Carrier per Shipment; any number of Shipments per Carrier"
//   countWords(bound, iri, name)                 "at most one Carrier"
//   joinsOf(data)                                the foreign keys of the binding manifests (snapshot.json's `data`)
//   joinChecks(g, data, {name, own})             [{severity, rule, prop, text}], for checks.js
//
// `over` ({functional, inverseFunctional, domain, range}) stands in for what the graph says: the property form
// shows the sentence for what is being typed. Pure.
import { NS, compareStrings } from "./turtle.js";
import { classIndex } from "./ontology.js";
import { readExpression } from "./expressions.js";
import { an } from "./fields.js";

const RDF_TYPE = NS.rdf + "type";
const OWL = (x) => NS.owl + x;
const RDFS = (x) => NS.rdfs + x;
const FUNCTIONAL = OWL("FunctionalProperty");
const INVERSE_FUNCTIONAL = OWL("InverseFunctionalProperty");
const node = (v) => ({ t: "iri", v });
const named = (o) => o && o.t === "iri";
const uniq = (xs) => [...new Set(xs)];

export const SHAPES = { "many-to-one": "many-to-one", "one-to-many": "one-to-many", "one-to-one": "one-to-one", "many-to-many": "many-to-many" };

/** The properties said to be the other direction of `p`, either way round. */
function inversesOf(g, p) {
  return uniq([...g.objects(node(p), OWL("inverseOf")), ...g.subjects(OWL("inverseOf"), node(p))].filter(named).map((o) => o.v)).filter((v) => v !== p);
}

/** The rules (restrictions) a class is directly a kind of, also those inside an "and"; kept with the graph. */
function rulesOf(g, c) {
  const cache = g.memo("relationship-rules", () => new Map());
  if (cache.has(c)) return cache.get(c);
  const out = [];
  const take = (x) => {
    if (!x || typeof x === "string") return;
    if (x.t === "and") x.items.forEach(take);
    else if ((x.t || "restriction") === "restriction") out.push(x);
  };
  for (const o of g.objects(node(c), RDFS("subClassOf"))) if (o.t === "bnode") take(readExpression(g, o));
  cache.set(c, out);
  return out;
}

const isClass = (g, v) => !!v && (g.has(node(v), RDF_TYPE, node(OWL("Class"))) || g.has(node(v), RDF_TYPE, node(RDFS("Class"))));

/**
 * How many things one `from` has through `prop`: {min, max} (max null when nothing limits it), from the property's
 * characteristics and the rules of `from` and its broader classes. `reverse`: through the other direction (how many
 * things have `prop` to one `from`). `to`: the classes the values are of (its range, the joined table's class),
 * for rules about a kind of value. `over`: {functional, inverseFunctional} as the form has them.
 */
export function bound(g, prop, { from = "", to = [], reverse = false, over = {} } = {}) {
  const k = classIndex(g);
  const invs = inversesOf(g, prop);
  const has = (p, type) => g.has(node(p), RDF_TYPE, node(type));
  const functional = "functional" in over ? !!over.functional : has(prop, FUNCTIONAL);
  const inverseFunctional = "inverseFunctional" in over ? !!over.inverseFunctional : has(prop, INVERSE_FUNCTIONAL);
  let max = null, min = 0;
  const one = reverse ? inverseFunctional || invs.some((q) => has(q, FUNCTIONAL)) : functional || invs.some((q) => has(q, INVERSE_FUNCTIONAL));
  if (one) max = 1;
  const values = uniq((Array.isArray(to) ? to : [to]).filter(Boolean).flatMap((c) => k.up(c)));
  for (const c of from ? k.up(from) : []) {
    for (const r of rulesOf(g, c)) {
      const mine = reverse ? (r.prop === prop && r.inverse) || (invs.includes(r.prop) && !r.inverse)
        : (r.prop === prop && !r.inverse) || (invs.includes(r.prop) && r.inverse);
      if (!mine) continue;
      const kind = typeof r.value === "string" ? r.value : null; // null: a kind of value said by an expression
      if ((r.how === "max" || r.how === "exactly") && (kind === "" || kind === OWL("Thing") || (kind && values.includes(kind)))) {
        max = max === null ? r.n : Math.min(max, r.n);
      }
      if (r.how === "min" || r.how === "exactly") min = Math.max(min, r.n);
      if (r.how === "some") min = Math.max(min, 1);
    }
  }
  return { min, max };
}

/** The shape of a relationship from how many each side has: "many-to-one" when each `from` has at most one. */
export function shapeOf(forward, reverse) {
  const a = forward.max === 1, b = reverse.max === 1;
  return a && b ? "one-to-one" : a ? "many-to-one" : b ? "one-to-many" : "many-to-many";
}

/**
 * The relationship an object property makes between its domain and its range (the first named of each, by IRI):
 * {from, to, forward, reverse, shape}; from or to "" when it doesn't say. `over`: {functional, inverseFunctional,
 * domain: [iri], range: [iri]} as the form has them.
 */
export function relationship(g, prop, over = {}) {
  const firstOf = (list, p) => (list || g.objects(node(prop), p).filter(named).map((o) => o.v)).filter(Boolean).sort(compareStrings);
  const domains = firstOf(over.domain, RDFS("domain")), ranges = firstOf(over.range, RDFS("range"));
  const from = domains[0] || "", to = ranges[0] || "";
  const forward = bound(g, prop, { from, to: ranges, over });
  const reverse = bound(g, prop, { from: to, to: domains, reverse: true, over });
  return { from, to, forward, reverse, shape: shapeOf(forward, reverse) };
}

/** 'Party' -> 'Parties', 'Transport mode' -> 'Transport modes' (English names of classes). */
export function plural(name) {
  if (/[^aeiou]y$/i.test(name)) return name.slice(0, -1) + "ies";
  if (/(s|x|z|ch|sh)$/i.test(name)) return name + "es";
  return name + "s";
}

/** "at most one", "exactly one", "at least one", "2 to 4", "any number of": and whether the name after it is plural. */
export function quantity({ min, max }) {
  if (max === 1) return [min >= 1 ? "exactly one" : "at most one", false];
  if (max === 0) return ["no", true];
  if (max !== null) return [min ? `${min} to ${max}` : `at most ${max}`, true];
  if (min === 1) return ["at least one", false];
  if (min > 1) return [`at least ${min}`, true];
  return ["any number of", true];
}

/** The relationship in words: "Each Shipment links to at most one Carrier; each Carrier is linked from any number of
 * Shipments." `name(iri)`: a class's name. */
export function relationshipText(rel, name) {
  const nm = (v) => (v ? name(v) : "thing");
  return `Each ${nm(rel.from)} links to ${countWords(rel.forward, rel.to, name)}; each ${nm(rel.to)} is linked from ${countWords(rel.reverse, rel.from, name)}.`;
}

/** How many of `v` in words: "at most one Carrier", "any number of Shipments". */
export function countWords(b, v, name) {
  const nm = v ? name(v) : "thing";
  const [q, many] = quantity(b);
  return `${q} ${many ? plural(nm) : nm}`;
}

/** The same, short: "at most one Carrier per Shipment; any number of Shipments per Carrier". */
export function relationshipShort(rel, name) {
  const nm = (v) => (v ? name(v) : "thing");
  return `${countWords(rel.forward, rel.to, name)} per ${nm(rel.from)}; ${countWords(rel.reverse, rel.from, name)} per ${nm(rel.to)}`;
}

/** The foreign keys of the binding manifests: [{source, label, table, column, is, joins, on, from, to, required}],
 * `from` and `to` the classes of the rows of the two tables ("" when a table isn't bound to one). With `by`, `from` is
 * the class of the thing whose number is in that column: a stop's operator is the operator of its train service. */
export function joinsOf(data) {
  const out = [];
  for (const s of data || []) for (const j of s.joins || []) out.push({ source: s.name, label: s.label, ...j });
  return out;
}

/**
 * What the data's foreign keys say against the properties they are bound to: [{severity, rule, prop, text}].
 * `own(iri)`: whether a property is the project's own (others can't be changed here); `name(iri)`: names.
 */
export function joinChecks(g, data, { name = (v) => v, own = () => true } = {}) {
  const k = classIndex(g);
  const out = [];
  const seen = new Set();
  const related = (x, cs) => !x || !cs.length || cs.some((c) => k.up(x).includes(c) || k.up(c).includes(x));
  const names = (vs) => (vs.length ? vs.map(name).join(" and ") : "anything");
  for (const j of joinsOf(data)) {
    const p = j.is;
    if (!p || !own(p) || !g.has(node(p), RDF_TYPE, node(OWL("ObjectProperty")))) continue;
    const place = `${j.table}.${j.column} → ${j.joins}`;
    const key = `${p}\u0000${place}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const domains = g.objects(node(p), RDFS("domain")).filter(named).map((o) => o.v).sort(compareStrings);
    const ranges = g.objects(node(p), RDFS("range")).filter(named).map((o) => o.v).sort(compareStrings);
    const from = isClass(g, j.from) ? j.from : "", to = isClass(g, j.to) ? j.to : "";
    const forward = related(from, domains) && related(to, ranges);
    const backward = (from || to) && related(from, ranges) && related(to, domains);
    const rows = !from ? "" : j.by ? `where each ${j.by} is ${an(name(from))}` : `whose rows are ${plural(name(from))}`;
    const target = to ? `${rows ? ", " : ""}joined to ${plural(name(to))}` : "";
    if (!forward && backward) {
      const invs = inversesOf(g, p);
      out.push({ severity: "warning", rule: "data-relationship", prop: p,
        text: `${j.label} binds ${place} to it, ${rows}${target}: the other direction, since it links ${names(domains)} to ${names(ranges)}. `
          + (invs.length ? `Bind the column to ${invs.map(name).join(" or ")} instead.` : "Bind the column to a property for that direction (its inverse), or swap its domain and range.") });
    } else if (!forward) {
      out.push({ severity: "warning", rule: "data-relationship", prop: p,
        text: `${j.label} binds ${place} to it, ${rows}${target}, but it links ${names(domains)} to ${names(ranges)}. Check the binding, or its domain and range.` });
      continue;
    }
    const reverse = !forward;
    const one = from || (reverse ? ranges[0] : domains[0]) || "";
    const other = to || (reverse ? domains[0] : ranges[0]) || "";
    const b = bound(g, p, { from: one, to: [other, ...(reverse ? domains : ranges)].filter(Boolean), reverse });
    if (b.max === 1) continue;
    const a = one ? name(one) : "row's thing", v = other ? name(other) : "value";
    const fix = reverse ? `make it inverse functional (no two ${plural(v)} have it to the same ${a})` : `make it functional (under How many: at most one)`;
    const rule = j.required ? ` and give ${a} the rule "${name(p)}: exactly 1 ${v}"` : "";
    out.push({ severity: "info", rule: "data-cardinality", prop: p,
      text: `${j.label} keeps at most one ${v} for each ${a}, in ${place}, but the ontology lets ${an(a)} have any number. `
        + `If ${an(a)} never has more than one, ${fix}${rule}; if it can, the data keeps only one of them: tell the data team.` });
  }
  return out;
}
