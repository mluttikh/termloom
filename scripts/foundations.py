"""Make the copies of the foundations that come with termloom (src/termloom/foundations/).

    python scripts/foundations.py            # download the versions in files/foundation.py, and write the copies
    python scripts/foundations.py --check    # only say whether they are what the copies were made from

Each is the compact copy that `termloom external add` makes, in English, with its license above it. A project gets the
file as it is. Run this after changing a version in PARTS, or what external.compact keeps.
"""

from __future__ import annotations

import argparse
import sys

from rdflib import RDF, RDFS, Graph, URIRef

from termloom.files.external import _fetch, _format, compact
from termloom.files.foundation import FOLDER, PARTS
from termloom.files.turtle import serialize

BFO = PARTS["bfo"].namespace
GITHUB = "https://raw.githubusercontent.com/"
# IOF Core uses relations of BFO's extension for time, such as "has proper continuant part at some time", which aren't in BFO itself.
EXTENSION = (GITHUB + "BFO-ontology/BFO-2020/release-2024-01-29/src/owl/profiles/temporal%20extensions/"
             "temporalized%20relations/owl/bfo-temporalized-relations.ttl")
CCO_LICENSE = GITHUB + "CommonCoreOntology/CommonCoreOntologies/v2.2/LICENSE"
MAKERS = {"bfo": "the makers of BFO (https://github.com/BFO-ontology/BFO-2020)",
          "cco": "CUBRC, INC and the contributors (https://github.com/CommonCoreOntology/CommonCoreOntologies)",
          "iof": "the Open Applications Group (https://github.com/iofoundry/ontology)"}


def read(url: str) -> Graph:
    data, kind = _fetch(url)
    return Graph().parse(data=data, format="xml" if url.endswith(".rdf") else _format(url, kind, data))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true", help="change nothing; exit code 1 when a copy differs")
    check = ap.parse_args().check
    whole = {p: read(part.source) for p, part in PARTS.items()}
    whole["extension"] = read(EXTENSION)
    core, wrong = compact(whole["bfo"], BFO, ["en"]), []
    for p, part in PARTS.items():
        g = compact(whole[p], part.namespace, ["en"])
        if p != "bfo":  # what it takes from BFO beyond BFO itself, or a name would be missing
            wider = compact(whole[p] + whole["extension"], BFO, ["en"])
            for x in {o for o in g.objects() if isinstance(o, URIRef) and str(o).startswith(BFO)}:
                if (x, RDFS.label, None) not in core:
                    g += wider.triples((x, None, None))
        g.bind(p, part.namespace)
        head = [f"{part.title} {part.version}, by {MAKERS[p]}.", f"From {part.source}",
                "An excerpt, made by termloom: names, definitions, examples, notes and the links between the classes, without the other",
                "rules. Read-only: termloom doesn't change it, and doesn't publish it.",
                f"License: {part.license}" + (", https://creativecommons.org/licenses/by/4.0/" if part.license == "CC BY 4.0" else "")]
        if p == "cco":
            head += ["", *_fetch(CCO_LICENSE)[0].decode().strip().split("\n")]
        text = "".join(f"# {line}".rstrip() + "\n" for line in head) + "\n" + serialize(g, {p: part.namespace, "bfo": BFO, "owl": "http://www.w3.org/2002/07/owl#",
                       "rdf": str(RDF), "rdfs": str(RDFS), "skos": "http://www.w3.org/2004/02/skos/core#"}, ["en"])
        file = FOLDER / f"{p}.ttl"
        same = file.is_file() and file.read_text(encoding="utf-8") == text
        print(f"{file.name}: {len(set(g.subjects(RDF.type, None)))} items, {len(text.encode()) / 1000:.0f} KB{'' if same else ', differs' if check else ', written'}")
        if not same:
            wrong.append(p)
            if not check:
                FOLDER.mkdir(exist_ok=True)
                file.write_text(text, encoding="utf-8")
    return 1 if check and wrong else 0


if __name__ == "__main__":
    sys.exit(main())
