# Round-trip corpus

Files in the shapes that other tools write: Protégé, VocBench/PoolParty-style SKOS, SKOS-XL, OBO-style
annotations, schema.org-style RDFS. `tests/test_corpus.py` puts each into a test project and checks
that the editor:

- reads it, and writes it exactly as `termloom check --fix` does;
- saves every term, class and property unchanged without changing the graph;
- saves a new definition without changing anything else.

They use the test project's namespaces (`https://example.org/test/` for terms, `…/test/ontology/` for
classes and properties) and are not taken from real vocabularies. Add a file here whenever a file
from the wild breaks the editor.
