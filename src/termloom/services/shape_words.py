"""What a SHACL result says, in words: "at station is missing" instead of "Less than 1 values on <…>-><…>".

A check that has its own message (sh:message) says that; these words are for the others, such as the checks the
editor makes from a class's rules."""

from __future__ import annotations

from rdflib import BNode, Graph, Literal, URIRef
from rdflib.namespace import OWL, RDF, RDFS, SKOS

from ..files.namespaces import SH
from ..files.project import LoadedProject, label_of


def last_part(iri: str) -> str:
    return iri.rstrip("/#").replace("#", "/").rsplit("/", 1)[-1] or iri


def _comparable(a, b) -> bool:
    try:
        return a.toPython() < b.toPython() or True
    except (AttributeError, TypeError):
        return False


class ShapeWords:
    """`data`: what is checked. Names come from it, or from the project."""

    def __init__(self, project: LoadedProject, data: Graph):
        from ..model.ontology import DATATYPE_NAMES

        self.project, self.data, self.kinds = project, data, DATATYPE_NAMES

    def name(self, node) -> str:
        if isinstance(node, Literal):
            return f'"{node}"'
        if isinstance(node, BNode):
            return "a value without a name"
        if any((node, p, None) in self.data for p in (RDFS.label, SKOS.prefLabel)):
            return label_of(self.data, node, self.project.config.default_language)
        return self.project.label(node)

    def thing(self, node) -> str:
        """What a problem is about: its name and address, or else its class and the last part of its address."""
        kind = next((self.project.label(t) for t in sorted(self.data.objects(node, RDF.type), key=str)
                     if isinstance(t, URIRef) and t != OWL.NamedIndividual), "")
        if isinstance(node, BNode):
            return f"{kind} without a name" if kind else "a thing without a name"
        if any((node, p, None) in self.data for p in (RDFS.label, SKOS.prefLabel)):
            return f"{self.name(node)} ({self.project.curie(node)})"
        return f"{kind} {last_part(str(node))}" if kind else self.project.curie(node)

    def path(self, g: Graph, path) -> str:
        if isinstance(path, URIRef):
            return self.name(path)
        inverse = g.value(path, SH.inversePath) if path is not None else None
        return f"{self.name(inverse)} (the other way round)" if isinstance(inverse, URIRef) else ""

    def a_kind(self, node) -> str:
        words = self.kinds.get(node) or self.project.label(node)
        return ("an " if words[:1].lower() in "aeiou" else "a ") + words

    def words(self, report: Graph, result, shapes: Graph) -> str:
        """"" when another result already says it: a text is no number, so it isn't "less than 0" either."""
        shape, value = report.value(result, SH.sourceShape), report.value(result, SH.value)
        focus, path = report.value(result, SH.focusNode), report.value(result, SH.resultPath)
        component = str(report.value(result, SH.sourceConstraintComponent) or "").rsplit("#", 1)[-1].removesuffix("ConstraintComponent")

        def of(p):
            """What the check asks for, as the shape says it."""
            return next((o for g in (shapes, report) for o in g.objects(shape, p)), None)

        about = self.path(report, path) or self.path(shapes, path)
        found = len(set(self.data.objects(focus, path))) if isinstance(path, URIRef) else None
        limit = of(SH[component[:1].lower() + component[1:]]) if component else None
        if component in ("MinCount", "MaxCount") and limit is not None:
            n = int(limit)
            if component == "MinCount":
                if n == 1 or found == 0:
                    return f"{about} is missing" + (f": it needs at least {n}" if n > 1 else "")
                return f"{about}: at least {n} values, but it has {found}"
            return f"{about}: at most {n} value{'' if n == 1 else 's'}" + (f", but it has {found}" if found else "")
        said = {"Datatype": lambda: f"isn't {self.a_kind(limit)}", "Class": lambda: f"isn't {self.a_kind(limit)}",
                "MinInclusive": lambda: f"is less than {limit}", "MinExclusive": lambda: f"isn't more than {limit}",
                "MaxInclusive": lambda: f"is more than {limit}", "MaxExclusive": lambda: f"isn't less than {limit}",
                "MinLength": lambda: f"is shorter than {limit} characters", "MaxLength": lambda: f"is longer than {limit} characters",
                "Pattern": lambda: f"doesn't match the pattern {limit}", "In": lambda: "isn't one of the values it can have",
                "NodeKind": lambda: "is a text or number, not a thing" if isinstance(value, Literal) else "is a thing, not a text or number",
                "HasValue": lambda: f"must include {self.name(limit)}"}.get(component)
        if component[3:] in ("Inclusive", "Exclusive") and of(SH.datatype) is not None and not _comparable(value, limit):
            return ""
        if said is None or limit is None:
            rule = f" (sh:{component[:1].lower() + component[1:]})" if component else ""
            return (f"{about}: " if about else "") + (f"{self.name(value)} " if value is not None else "it ") + f"doesn't meet a check{rule}"
        if component == "HasValue" or value is None:
            return f"{about or 'it'} {said()}"
        return (f"{about}: " if about else "") + f"{self.name(value)} {said()}"
