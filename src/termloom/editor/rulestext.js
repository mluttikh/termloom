// What the form of a class says about its place, definition, rules and keys, as one text in Manchester syntax, and back.

import { ExpressionError, Parser, tokenize } from "./expressions.js";
import { sameRule } from "./ontology.js";
import { NS } from "./turtle.js";

const HEADERS = ["EquivalentTo", "SubClassOf", "DisjointWith", "DisjointUnionOf", "HasKey"];
const HELD = [NS.owl + "equivalentClass", NS.rdfs + "subClassOf", NS.owl + "disjointWith", NS.owl + "disjointUnionOf", NS.owl + "hasKey"];
const HOWS = ["and", "or", "some", "only", "value", "min", "max", "exactly", "self"];

/** A mistake in the text, with the line it is on. */
export class RulesError extends Error {
  constructor(line, message) {
    super(`Line ${line}: ${message}`);
    this.line = line;
  }
}

/** What the text can't hold: rules and definitions with a part that is kept as written, and other statements of these kinds. */
export function notInText(O, form) {
  const cant = (x) => typeof x !== "string" && (x.fixed || x.t === "fixed" || O.expressionText(x) === null);
  return { rules: form.rules.filter(cant), defined: form.defined.filter(cant), kept: form.kept.filter((k) => HELD.includes(k.p)) };
}

/** The text of a class's form, and per rule, definition, key and division the line it is on: {text, lines}. */
export function rulesText(O, form) {
  const out = [], lines = { rule: [], defined: [], key: [], division: [] };
  const name = (v) => O.manchesterName(v);
  const section = (header, items) => {
    if (!items.length) return;
    out.push(`${header}:`);
    items.forEach(([text, kind], k) => {
      if (kind) lines[kind].push(out.length + 1);
      out.push(...`    ${text}${k < items.length - 1 ? "," : ""}`.split("\n"));
    });
  };
  const written = (list, kind) => list.map((x) => [O.expressionText(x), kind]).filter(([text]) => text !== null);
  section("EquivalentTo", [...form.equivalent.map((v) => [name(v)]), ...written(form.defined, "defined")]);
  section("SubClassOf", [...form.superclasses.map((v) => [name(v)]), ...written(form.rules.filter((r) => !r.fixed), "rule")]);
  section("DisjointWith", form.disjoint.map((v) => [name(v)]));
  // One header for each: a comma would make it one list.
  for (const parts of form.divisions) section("DisjointUnionOf", [[parts.map(name).join(", "), "division"]]);
  for (const key of form.keys) section("HasKey", [[key.map(name).join(" "), "key"]]);
  return { text: out.join("\n"), lines };
}

/** What the text says, as the form's fields: {fields, lines}. Throws a RulesError. `form` is asked what the class is, `before` are
 * rules and definitions as they were read: one that says the same is used again, so that it is saved exactly as it was. */
export function readRules(O, text, form, before = [], id = "") {
  const lineAt = (offset) => text.slice(0, offset).split("\n").length;
  let tokens;
  try { tokens = tokenize(text); } catch (e) {
    if (e instanceof ExpressionError) throw new RulesError(lineAt(e.offset), e.message);
    throw e;
  }
  const fail = (token, message) => { throw new RulesError(lineAt(token[3]), message); };
  const fields = { equivalent: [], defined: [], superclasses: [], rules: [], disjoint: [], divisions: [], keys: [] };
  const lines = { rule: [], defined: [], key: [], division: [] };
  const left = [...before];
  const again = (x) => {
    const k = left.findIndex((y) => sameRule(x, y));
    return k < 0 ? x : left.splice(k, 1)[0];
  };
  const add = (list, v) => { if (!list.includes(v)) list.push(v); };
  const resolve = (t, kind) => O.manchesterIri(t, kind);

  const parse = (item) => {
    const parser = new Parser(item, resolve);
    try { return parser.parse(); } catch (e) {
      if (e instanceof ExpressionError) fail(item[Math.min(parser.at, item.length - 1)], e.message);
      throw e;
    }
  };
  const property = (token) => {
    if (!["name", "quoted", "iri"].includes(token[0])) fail(token, `Expected a property, not '${token[1]}'.`);
    return (token[0] === "iri" ? token[1] : resolve(token[1], "property")) || fail(token, `There is no property '${token[1]}'.`);
  };
  const named = (item, what) => {
    const x = parse(item);
    return typeof x === "string" ? x : fail(item[0], `${what} holds names of classes only, not a rule.`);
  };
  /** The parts between the commas that are not inside brackets. */
  const split = (body) => {
    const items = [[]];
    let depth = 0, comma = null;
    body.forEach((t, k) => {
      const mark = t[0] === "open" ? t[1] : "";
      if (mark === "," && depth <= 0) {
        if (!items.at(-1).length) fail(t, "There is nothing before this comma.");
        items.push([]);
        comma = t;
        return;
      }
      const last = items.at(-1).at(-1);
      // Without its comma, "carries min 1" and the next line could be read as one rule.
      if (last && depth <= 0 && lineAt(t[3]) > lineAt(last[3]) && ends(last) && !(t[0] === "keyword" && HOWS.includes(t[1])) && mark !== "[" && mark !== ")") {
        throw new RulesError(lineAt(last[3]), "End it with a comma, or go on with 'and' or 'or'.");
      }
      if (["(", "{", "["].includes(mark)) depth += 1;
      if ([")", "}", "]"].includes(mark)) depth -= 1;
      items.at(-1).push(t);
    });
    if (!items.at(-1).length) items.pop(); // a comma after the last one
    return comma || items.length ? items : [];
  };
  const read = {
    EquivalentTo: (items) => items.forEach((item) => {
      const x = parse(item);
      if (typeof x !== "string") { lines.defined.push(lineAt(item[0][3])); return fields.defined.push(again(x)); }
      if (x === form.iri) fail(item[0], "A class is always the same as itself.");
      return add(fields.equivalent, x);
    }),
    SubClassOf: (items) => items.forEach((item) => {
      const x = parse(item);
      if (typeof x === "string") return add(fields.superclasses, x);
      lines.rule.push(lineAt(item[0][3]));
      return fields.rules.push(again(x));
    }),
    DisjointWith: (items) => items.forEach((item) => add(fields.disjoint, named(item, "DisjointWith"))),
    DisjointUnionOf: (items) => {
      if (!items.length) return;
      lines.division.push(lineAt(items[0][0][3]));
      fields.divisions.push(items.map((item) => named(item, "DisjointUnionOf")));
    },
  };

  const isHeader = (t) => t[0] === "name" && /^[A-Za-z]+:$/.test(t[1]);
  let k = 0;
  if (tokens.length && !isHeader(tokens[0])) fail(tokens[0], "Say first what the lines are, such as SubClassOf: for broader classes and rules.");
  while (k < tokens.length) {
    const head = tokens[k++];
    const body = [];
    while (k < tokens.length && !isHeader(tokens[k])) body.push(tokens[k++]);
    const word = String(head[1]).slice(0, -1), known = HEADERS.find((x) => x.toLowerCase() === word.toLowerCase());
    if (word.toLowerCase() === "class") { // as on the website and in Protégé: fine for this class only
      const [t] = body;
      if (!t || body.length > 1) fail(head, "Write one name after Class:, or remove the line.");
      const same = t[1] === id || (t[0] === "iri" ? t[1] : resolve(t[1], "class")) === form.iri;
      if (!same || !(form.iri || id)) fail(head, `This text is about ${t[1]}. Remove this line to use the rest here.`);
    } else if (!known) fail(head, `'${head[1]}' can't be used here. Use ${HEADERS.slice(0, -1).map((x) => `${x}:`).join(", ")} or HasKey:.`);
    else if (known === "HasKey") { // the properties of one key, with or without commas
      const props = body.filter((t) => !(t[0] === "open" && t[1] === ","));
      if (props.length) {
        lines.key.push(lineAt(props[0][3]));
        fields.keys.push([...new Set(props.map(property))]);
      }
    } else read[known](split(body));
  }
  const kept = notInText(O, form);
  fields.rules.push(...kept.rules);
  fields.defined.push(...kept.defined);
  return { fields, lines };
}

/** Can a rule end with this token? */
function ends([kind, text]) {
  if (kind === "open") return [")", "}", "]"].includes(text);
  return kind !== "compare" && (kind !== "keyword" || text === "self");
}
