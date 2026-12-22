"""OWL class expressions: read from a graph, written to one, and as text in Manchester syntax.

The editor's class-expression builder (editor/expressions.js) has the same model, reader, writer, parser and
printer; tests/expression-cases.json keeps the two identical. An expression is:

    "https://…/Vehicle"                                 a named class or datatype (a string)
    {"t": "and" | "or", "items": [x, …]}                all of / any of
    {"t": "not", "item": x}                             not
    {"t": "oneOf", "items": [term, …]}                  one of these individuals (or values)
    {"t": "facets", "base": iri, "facets": [            a kind of value with limits: xsd:integer[>= 18]
        {"f": "minInclusive", "v": term}, …]}
    {"t": "restriction", "prop": iri, "inverse": bool,  a rule about a property:
     "how": "some" | "only" | "value" | "self" | "min" | "max" | "exactly", "n": int, "value": x | term | ""}
    {"t": "fixed", "node": …}                           something else, kept exactly as it is

where a term is {"t": "iri", "v": iri} or {"t": "lit", "v": text, "lang": "", "dt": ""}. A restriction's
value is "" for owl:Thing (some, only) or no class at all (min, max, exactly).
"""

from __future__ import annotations

import re
from collections.abc import Callable

from rdflib import BNode, Graph, Literal, URIRef
from rdflib.collection import Collection
from rdflib.namespace import OWL, RDF, RDFS, XSD
from rdflib.term import Node

HOWS = ("some", "only", "value", "self", "min", "max", "exactly")
COUNTS = {"min": "minCardinality", "max": "maxCardinality", "exactly": "cardinality"}
QUALIFIED = {"min": "minQualifiedCardinality", "max": "maxQualifiedCardinality", "exactly": "qualifiedCardinality"}
DATATYPES = {str(RDF.langString), str(RDF.PlainLiteral), str(RDFS.Literal), str(OWL.real), str(OWL.rational)}
# Limits on a kind of value (XML Schema facets), as Manchester syntax writes them.
FACETS = {">=": "minInclusive", ">": "minExclusive", "<=": "maxInclusive", "<": "maxExclusive", "length": "length",
          "minLength": "minLength", "maxLength": "maxLength", "pattern": "pattern", "langRange": "langRange"}
FACET_SYMBOLS = {v: k for k, v in FACETS.items()}
COUNT_FACETS = ("length", "minLength", "maxLength")
TEXT_FACETS = ("pattern", "langRange")


def facet_datatype(base: str, facet: str) -> str:
    """The datatype of a facet's value: a count for lengths, plain text for patterns, else the base's."""
    return str(XSD.nonNegativeInteger) if facet in COUNT_FACETS else "" if facet in TEXT_FACETS else base


class ExpressionError(ValueError):
    pass


def is_datatype_iri(g: Graph | None, v: str) -> bool:
    return v.startswith(str(XSD)) or v in DATATYPES or (g is not None and (URIRef(v), RDF.type, RDFS.Datatype) in g)


# -- reading -----------------------------------------------------------------------------------------

def _preds(g: Graph, node) -> dict:
    out: dict = {}
    for p, o in g.predicate_objects(node):
        out.setdefault(p, []).append(o)
    return out


def _list(g: Graph, head) -> list | None:
    try:
        return list(Collection(g, head))
    except Exception:  # noqa: BLE001 - a broken list is kept as written
        return None


def _term(o) -> dict | None:
    if isinstance(o, URIRef):
        return {"t": "iri", "v": str(o)}
    if isinstance(o, Literal):
        return {"t": "lit", "v": str(o), "lang": o.language or "", "dt": str(o.datatype) if o.datatype else ""}
    return None


def read(g: Graph, node):
    """The expression at `node`, or {"t": "fixed", "node": node} if it uses something the model doesn't have."""
    x = _read(g, node)
    return x if x is not None else {"t": "fixed", "node": node}


def _read(g: Graph, node):
    if isinstance(node, URIRef):
        return str(node)
    if not isinstance(node, BNode):
        return None
    ps = _preds(g, node)
    types = {str(t) for t in ps.pop(RDF.type, [])}
    singles = {p: v[0] for p, v in ps.items() if len(v) == 1}
    if len(singles) != len(ps):
        return None
    if types <= {str(RDFS.Datatype)} and set(singles) == {OWL.onDatatype, OWL.withRestrictions}:
        base, items = singles[OWL.onDatatype], _list(g, singles[OWL.withRestrictions])
        if not isinstance(base, URIRef) or not items:
            return None
        facets = []
        for r in items:
            rp = list(g.predicate_objects(r))
            if len(rp) != 1 or not str(rp[0][0]).startswith(str(XSD)) or str(rp[0][0])[len(str(XSD)):] not in FACET_SYMBOLS \
                    or not isinstance(rp[0][1], Literal):
                return None
            facets.append({"f": str(rp[0][0])[len(str(XSD)):], "v": _term(rp[0][1])})
        return {"t": "facets", "base": str(base), "facets": facets}
    if types <= {str(OWL.Class), str(RDFS.Datatype)} and len(ps) == 1:
        (p, o), = singles.items()
        if p in (OWL.intersectionOf, OWL.unionOf):
            items = _list(g, o)
            if not items or len(items) < 2:
                return None
            xs = [_read(g, i) for i in items]
            return None if any(x is None for x in xs) else {"t": "and" if p == OWL.intersectionOf else "or", "items": xs}
        if p in (OWL.complementOf, OWL.datatypeComplementOf):
            x = _read(g, o)
            return None if x is None else {"t": "not", "item": x}
        if p == OWL.oneOf:
            items = _list(g, o)
            terms = [_term(i) for i in items or []]
            return None if not terms or any(t is None for t in terms) else {"t": "oneOf", "items": terms}
        return None
    if not (types <= {str(OWL.Restriction)}) or OWL.onProperty not in singles:
        return None
    prop = singles.pop(OWL.onProperty)
    inverse = False
    if isinstance(prop, BNode):
        pp = _preds(g, prop)
        if list(pp) != [OWL.inverseOf] or len(pp[OWL.inverseOf]) != 1 or not isinstance(pp[OWL.inverseOf][0], URIRef):
            return None
        prop, inverse = pp[OWL.inverseOf][0], True
    if not isinstance(prop, URIRef):
        return None
    r = {"t": "restriction", "prop": str(prop), "inverse": inverse, "how": "", "n": 1, "value": ""}
    if len(singles) == 1:
        (p, o), = singles.items()
        if p in (OWL.someValuesFrom, OWL.allValuesFrom):
            x = _read(g, o)
            if x is None:
                return None
            r.update(how="some" if p == OWL.someValuesFrom else "only", value="" if x == str(OWL.Thing) else x)
            return r
        if p == OWL.hasValue:
            value = _term(o)
            r.update(how="value", value=value)
            return r if value else None
        if p == OWL.hasSelf:
            r.update(how="self")
            return r if str(o) == "true" else None
        for how, q in COUNTS.items():
            if p == OWL[q] and _count(o) is not None:
                r.update(how=how, n=_count(o))
                return r
        return None
    if len(singles) == 2:
        on = singles.pop(OWL.onClass, None) or singles.pop(OWL.onDataRange, None)
        if on is None or len(singles) != 1:
            return None
        (p, o), = singles.items()
        for how, q in QUALIFIED.items():
            if p == OWL[q] and _count(o) is not None:
                x = _read(g, on)
                if x is None:
                    return None
                r.update(how=how, n=_count(o), value=x)
                return r
    return None


def _count(o) -> int | None:
    return int(str(o)) if isinstance(o, Literal) and re.fullmatch(r"\d+", str(o)) else None


# -- writing -----------------------------------------------------------------------------------------

def is_data(x, is_dt: Callable[[str], bool]) -> bool:
    if isinstance(x, str):
        return is_dt(x)
    t = x.get("t")
    if t == "oneOf":
        return all(i["t"] == "lit" for i in x["items"])
    if t == "facets":
        return True
    if t in ("and", "or"):
        return bool(x["items"]) and all(is_data(i, is_dt) for i in x["items"])
    if t == "not":
        return is_data(x["item"], is_dt)
    return False


def _literal(t: dict) -> Literal:
    if t.get("lang"):
        return Literal(t["v"], lang=t["lang"])
    return Literal(t["v"], datatype=URIRef(t["dt"])) if t.get("dt") else Literal(t["v"])


def _node(t: dict):
    return URIRef(t["v"]) if t["t"] == "iri" else _literal(t)


def write(g: Graph, x, is_dt: Callable[[str], bool] | None = None):
    """Add the expression to `g`; returns its node (an IRI for a named class)."""
    is_dt = is_dt or (lambda v: is_datatype_iri(g, v))
    if isinstance(x, str):
        return URIRef(x)
    t = x.get("t", "restriction")
    if t == "fixed":
        return x["node"]  # its statements are kept by the caller
    b = BNode()
    if t == "facets":
        g.add((b, RDF.type, RDFS.Datatype))
        g.add((b, OWL.onDatatype, URIRef(x["base"])))
        items: list[Node] = []
        for f in x["facets"]:
            r = BNode()
            g.add((r, XSD[f["f"]], _literal(f["v"])))
            items.append(r)
        head = BNode()
        Collection(g, head, items)
        g.add((b, OWL.withRestrictions, head))
        return b
    if t in ("and", "or", "not", "oneOf"):
        data = is_data(x, is_dt)
        g.add((b, RDF.type, RDFS.Datatype if data else OWL.Class))
        if t == "not":
            g.add((b, OWL.datatypeComplementOf if data else OWL.complementOf, write(g, x["item"], is_dt)))
        else:
            items = [_node(i) for i in x["items"]] if t == "oneOf" else [write(g, i, is_dt) for i in x["items"]]
            head = BNode()
            Collection(g, head, items)
            g.add((b, OWL.oneOf if t == "oneOf" else OWL.intersectionOf if t == "and" else OWL.unionOf, head))
        return b
    g.add((b, RDF.type, OWL.Restriction))
    prop = URIRef(x["prop"])
    if x.get("inverse"):
        inv = BNode()
        g.add((inv, OWL.inverseOf, prop))
        prop = inv
    g.add((b, OWL.onProperty, prop))
    how, value = x["how"], x.get("value", "")
    if how in ("some", "only"):
        g.add((b, OWL.someValuesFrom if how == "some" else OWL.allValuesFrom,
               write(g, value, is_dt) if value else OWL.Thing))
    elif how == "value":
        g.add((b, OWL.hasValue, _node(value)))
    elif how == "self":
        g.add((b, OWL.hasSelf, Literal("true", datatype=XSD.boolean)))
    elif how in COUNTS:
        n = Literal(str(max(0, int(x.get("n") or 0))), datatype=XSD.nonNegativeInteger)
        if value and value != str(OWL.Thing):
            g.add((b, OWL[QUALIFIED[how]], n))
            g.add((b, OWL.onDataRange if is_data(value, is_dt) else OWL.onClass, write(g, value, is_dt)))
        else:
            g.add((b, OWL[COUNTS[how]], n))
    else:
        raise ExpressionError(f"Unknown kind of rule '{how}'.")
    return b


# -- Manchester syntax -------------------------------------------------------------------------------

KEYWORDS = {"and", "or", "not", "some", "only", "value", "min", "max", "exactly", "self", "inverse"}
TOKEN = re.compile(r"""\s*(?:
    (?P<open>[(){},\[\]])
  | <(?P<iri>[^>\s]*)>
  | (?P<compare><=|>=|<|>)
  | '(?P<quoted>[^']*)'
  | "(?P<string>(?:[^"\\]|\\.)*)"(?:@(?P<lang>[A-Za-z][A-Za-z0-9-]*)|\^\^(?P<dt><[^>\s]*>|[A-Za-z_][\w.-]*:[\w.-]*))?
  | (?P<number>[+-]?\d+(?:\.\d+)?)(?![\w:])
  | (?P<name>[A-Za-z_][\w.-]*(?::[\w.-]*)?)
  | (?P<bad>\S)
)""", re.VERBOSE | re.ASCII)


def tokenize(text: str) -> list[tuple[str, str, str]]:
    """(kind, text, extra) tokens; extra is a literal's language or datatype."""
    out = []
    pos = 0
    text = text.strip()
    while pos < len(text):
        m = TOKEN.match(text, pos)
        if not m or m.end() == pos:
            break
        pos = m.end()
        kind = m.lastgroup or ""
        if kind in ("lang", "dt"):
            kind = "string"
        if m.group("string") is not None:
            extra = ("@" + m.group("lang")) if m.group("lang") else ("^^" + m.group("dt")) if m.group("dt") else ""
            out.append(("string", re.sub(r"\\(.)", r"\1", m.group("string")), extra))
        elif kind == "bad":
            if m.group("bad") in "'\"<":
                raise ExpressionError(f"A closing {m.group('bad')} is missing.")
            raise ExpressionError(f"Unexpected '{m.group('bad')}'.")
        elif kind == "name" and m.group("name").lower() in KEYWORDS:
            out.append(("keyword", m.group("name").lower(), ""))
        else:
            out.append((kind, m.group(kind), ""))
    return out


class _Parser:
    def __init__(self, text: str, resolve: Callable[[str, str], str | None]):
        self.tokens = tokenize(text)
        self.i = 0
        self.resolve = resolve

    def peek(self, offset: int = 0):
        j = self.i + offset
        return self.tokens[j] if j < len(self.tokens) else ("end", "", "")

    def take(self):
        t = self.peek()
        self.i += 1
        return t

    def is_kw(self, word: str, offset: int = 0) -> bool:
        k, v, _ = self.peek(offset)
        return k == "keyword" and v == word

    def expect(self, kind: str, v: str, what: str):
        k, val, _ = self.peek()
        if k != kind or val != v:
            raise ExpressionError(f"{what} is missing." if k == "end" else f"Expected {what.lower()}, not '{val}'.")
        self.take()

    def parse(self):
        if not self.tokens:
            raise ExpressionError("Write a class expression, such as: Vehicle and (hasWheel min 4 Wheel).")
        x = self.or_()
        if self.peek()[0] != "end":
            raise ExpressionError(f"Unexpected '{self.peek()[1]}'. Join parts with 'and' or 'or'.")
        return x

    def or_(self):
        items = [self.and_()]
        while self.is_kw("or"):
            self.take()
            items.append(self.and_())
        return items[0] if len(items) == 1 else {"t": "or", "items": items}

    def and_(self):
        items = [self.not_()]
        while self.is_kw("and"):
            self.take()
            items.append(self.not_())
        return items[0] if len(items) == 1 else {"t": "and", "items": items}

    def not_(self):
        if self.is_kw("not"):
            self.take()
            return {"t": "not", "item": self.not_()}
        return self.primary()

    def name(self, prop: bool) -> str:
        k, v, _ = self.take()
        if k == "end":
            raise ExpressionError("The expression stops too early." if not prop else "A property is missing.")
        if k not in ("name", "quoted", "iri"):
            raise ExpressionError(f"Expected a {'property' if prop else 'class'}, not '{v}'.")
        if k == "iri":
            return v
        found = self.resolve(v, "property" if prop else "class")
        if not found:
            raise ExpressionError(f"There is no {'property' if prop else 'class or individual'} '{v}'.")
        return found

    def primary(self):
        k, v, _ = self.peek()
        if k == "open" and v == "(":
            self.take()
            x = self.or_()
            self.expect("open", ")", "A closing bracket")
            return x
        if k == "open" and v == "{":
            self.take()
            items = [self.item()]
            while self.peek()[:2] == ("open", ","):
                self.take()
                items.append(self.item())
            self.expect("open", "}", "A closing }")
            return {"t": "oneOf", "items": items}
        if self.is_kw("inverse"):
            self.take()
            bracket = self.peek()[:2] == ("open", "(")
            if bracket:
                self.take()
            prop = self.name(True)
            if bracket:
                self.expect("open", ")", "A closing bracket")
            return self.restriction(prop, True)
        if k == "end":
            raise ExpressionError("The expression stops too early.")
        if k in ("keyword", "open", "string", "number"):
            raise ExpressionError(f"Expected a class, not '{v}'.")
        nk, nv, _ = self.peek(1)
        if nk == "keyword" and nv in HOWS:
            return self.restriction(self.name(True), False)
        found = self.name(False)
        if self.peek()[:2] == ("open", "["):
            return self.facets(found)
        return found

    def facets(self, base: str) -> dict:
        self.take()
        facets = []
        while True:
            k, v, _ = self.take()
            symbol = v if k in ("compare", "name") else ""
            if symbol not in FACETS:
                raise ExpressionError("Expected a limit: >=, >, <=, <, length, minLength, maxLength or pattern." if k != "end"
                                      else "A closing ] is missing.")
            f = FACETS[symbol]
            facets.append({"f": f, "v": self.facet_value(base, f)})
            k, v, _ = self.take()
            if (k, v) == ("open", "]"):
                return {"t": "facets", "base": base, "facets": facets}
            if (k, v) != ("open", ","):
                raise ExpressionError("A closing ] is missing." if k == "end" else f"Expected , or ], not '{v}'.")

    def facet_value(self, base: str, f: str) -> dict:
        k, v, extra = self.peek()
        if k == "number" or (k == "string" and not extra):
            self.take()
            if f in COUNT_FACETS and not re.fullmatch(r"\d+", v):
                raise ExpressionError(f"Expected a whole number after '{FACET_SYMBOLS[f]}'.")
            return {"t": "lit", "v": v, "lang": "", "dt": facet_datatype(base, f)}
        if k == "string":
            return self.item()
        raise ExpressionError("A value is missing." if k == "end" else f"Expected a value, not '{v}'.")

    def restriction(self, prop: str, inverse: bool):
        k, how, _ = self.take()
        if k != "keyword" or how not in HOWS:
            raise ExpressionError(f"Expected some, only, value, min, max or exactly after '{self.short(prop)}'.")
        r = {"t": "restriction", "prop": prop, "inverse": inverse, "how": how, "n": 1, "value": ""}
        if how in ("some", "only"):
            r["value"] = self.not_()
            if r["value"] == str(OWL.Thing):
                r["value"] = ""
        elif how == "value":
            r["value"] = self.item()
        elif how in COUNTS:
            nk, nv, _ = self.take()
            if nk != "number" or not re.fullmatch(r"\d+", nv):
                raise ExpressionError(f"Expected a number after '{how}'.")
            r["n"] = int(nv)
            nk, nv, _ = self.peek()
            if nk in ("name", "quoted", "iri") or (nk == "open" and nv in "({") or self.is_kw("not") or self.is_kw("inverse"):
                r["value"] = self.not_()
                if r["value"] == str(OWL.Thing):
                    r["value"] = ""
        return r

    def short(self, v: str) -> str:
        return re.split(r"[#/]", v)[-1]

    def item(self) -> dict:
        k, v, extra = self.take()
        if k == "string":
            if extra.startswith("@"):
                return {"t": "lit", "v": v, "lang": extra[1:], "dt": ""}
            if extra.startswith("^^"):
                dt = extra[2:]
                dt = dt[1:-1] if dt.startswith("<") else self.resolve(dt, "datatype")
                if not dt:
                    raise ExpressionError(f"Unknown datatype '{extra[2:]}'.")
                return {"t": "lit", "v": v, "lang": "", "dt": dt}
            return {"t": "lit", "v": v, "lang": "", "dt": ""}
        if k == "number":
            return {"t": "lit", "v": v, "lang": "", "dt": str(XSD.decimal if "." in v else XSD.integer)}
        if k == "name" and v in ("true", "false"):
            return {"t": "lit", "v": v, "lang": "", "dt": str(XSD.boolean)}
        if k == "iri":
            return {"t": "iri", "v": v}
        if k in ("name", "quoted"):
            found = self.resolve(v, "individual")
            if not found:
                raise ExpressionError(f"There is no individual '{v}'.")
            return {"t": "iri", "v": found}
        raise ExpressionError("A value is missing." if k == "end" else f"Expected an individual or a value, not '{v}'.")


def parse(text: str, resolve: Callable[[str, str], str | None]):
    """Manchester syntax to an expression. `resolve(name, kind)` gives the IRI of a name (an identifier,
    prefix:name, or a 'quoted name') that must be a "property", "class" (or datatype), "individual" or
    "datatype"; or None."""
    return _Parser(text, resolve).parse()


def _literal_text(t: dict, short: Callable[[str], str]) -> str:
    v, dt = t["v"], t.get("dt", "")
    if dt == str(XSD.integer) and re.fullmatch(r"[+-]?\d+", v):
        return v
    if dt == str(XSD.decimal) and re.fullmatch(r"[+-]?\d+\.\d+", v):
        return v
    if dt == str(XSD.boolean) and v in ("true", "false"):
        return v
    quoted = '"' + v.replace("\\", "\\\\").replace('"', '\\"') + '"'
    if t.get("lang"):
        return f"{quoted}@{t['lang']}"
    return f"{quoted}^^{short(dt)}" if dt and dt != str(XSD.string) else quoted


def to_text(x, short: Callable[[str], str]) -> str | None:
    """An expression in Manchester syntax; `short(iri)` writes a name. None if part of it is kept as written."""
    def go(x, inner: bool) -> str | None:
        if isinstance(x, str):
            return short(x)
        t = x.get("t", "restriction")
        if t == "fixed":
            return None
        if t in ("and", "or"):
            parts = [go(i, True) for i in x["items"]]
            words = [p for p in parts if p is not None]
            if len(words) < len(parts):
                return None
            text = f" {t} ".join(words)
            return f"({text})" if inner else text
        if t == "not":
            body = go(x["item"], True)  # brackets around anything but a name or a list
            return None if body is None else f"not {body}"
        if t == "oneOf":
            return "{" + ", ".join(short(i["v"]) if i["t"] == "iri" else _literal_text(i, short) for i in x["items"]) + "}"
        if t == "facets":
            return short(x["base"]) + "[" + ", ".join(
                f"{FACET_SYMBOLS[f['f']]} {_facet_text(x['base'], f, short)}" for f in x["facets"]) + "]"
        prop = ("inverse " if x.get("inverse") else "") + short(x["prop"])
        how, value = x["how"], x.get("value", "")
        if how == "self":
            return _wrap(f"{prop} Self", inner)
        if how == "value":
            v = short(value["v"]) if value["t"] == "iri" else _literal_text(value, short)
            return _wrap(f"{prop} value {v}", inner)
        filler = go(value, True) if value else None
        if value and filler is None:
            return None
        if how in ("some", "only"):
            return _wrap(f"{prop} {how} {filler if value else short(str(OWL.Thing))}", inner)
        return _wrap(f"{prop} {how} {x.get('n', 0)}" + (f" {filler}" if value else ""), inner)
    return go(x, False)


def _facet_text(base: str, f: dict, short) -> str:
    v = f["v"]
    if not v.get("lang") and (v.get("dt") or "") == facet_datatype(base, f["f"]):
        return v["v"] if re.fullmatch(r"[+-]?\d+(\.\d+)?", v["v"]) else '"' + v["v"].replace("\\", "\\\\").replace('"', '\\"') + '"'
    return _literal_text(v, short)


def _wrap(text: str, inner: bool) -> str:
    return f"({text})" if inner else text
