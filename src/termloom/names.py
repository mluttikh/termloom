"""Terms by what people call them: the identifier made from a name, and the term that an identifier, a name or an IRI
stands for."""

from __future__ import annotations

import re
import unicodedata
from pathlib import Path

from rdflib import URIRef
from rdflib.namespace import RDF, SKOS

from .config import Config
from .project import iter_ttl_files, label_of
from .turtle import parse_turtle


class AuthoringError(Exception):
    pass


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    text = re.sub(r"[^A-Za-z0-9]+", "-", text).strip("-").lower()
    return text or "term"


class Resolver:
    """Resolve a reference (id, prefixed name, IRI or label) to a concept IRI."""

    def __init__(self, config: Config):
        self.config = config
        self.by_id: dict[str, URIRef] = {}
        self.by_label: dict[str, URIRef] = {}
        self.where: dict[str, Path] = {}  # id -> the file that describes the term (any file, not only its own)
        self.files: dict[Path, set[str]] = {}  # file -> ids of the terms in it
        from .external import files as external_files

        external = set(external_files(config))
        for path in iter_ttl_files(config.root):
            if path.resolve() in external:  # other vocabularies' terms aren't ours to refer to by name
                continue
            try:
                g = parse_turtle(path.read_text(encoding="utf-8"))
            except Exception:  # noqa: BLE001 (a file that can't be read: validate reports it)
                continue
            for c in g.subjects(RDF.type, SKOS.Concept):
                if not isinstance(c, URIRef):
                    continue
                self.register(c, label_of(g, c, config.default_language))
                cid = str(c)[len(config.base_iri):] if str(c).startswith(config.base_iri) else ""
                if cid:
                    self.where.setdefault(cid, path)
                    self.files.setdefault(path.resolve(), set()).add(cid)

    def register(self, iri: URIRef, label: str) -> None:
        s = str(iri)
        if s.startswith(self.config.base_iri):
            self.by_id[s[len(self.config.base_iri):]] = iri
        self.by_label.setdefault(label.strip().lower(), iri)

    def resolve(self, ref: str) -> URIRef:
        ref = ref.strip()
        if ref.startswith(("http://", "https://")):
            return URIRef(ref)
        if ref.startswith(self.config.prefix + ":"):
            ref = ref[len(self.config.prefix) + 1:]
        if ref in self.by_id:
            return self.by_id[ref]
        if ref.lower() in self.by_label:
            return self.by_label[ref.lower()]
        if slugify(ref) in self.by_id:
            return self.by_id[slugify(ref)]
        raise AuthoringError(f"Cannot find a term called '{ref}'.")
