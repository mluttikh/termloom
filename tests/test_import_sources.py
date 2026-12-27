"""Sources from a list in CSL JSON or BibTeX (`termloom sources --from`, changes/import_sources.py)."""

import json

from termloom.apps.cli import main
from termloom.files.source_files import read_sources

LIST = [{"id": "craft", "type": "book", "title": "The Craft of Research", "ISBN": "9780226239736", "abstract": "Long"},
        {"id": "1/ABCD1234", "type": "document", "title": "Half pallets: rules # 1", "language": "nl"}]


def test_the_command_shows_first_and_then_writes(config, capsys):
    root = config.root
    (root / "list.json").write_text(json.dumps(LIST))
    command = ["-C", str(root), "sources", "--from", str(root / "list.json")]
    assert main(command) == 0
    out = capsys.readouterr().out
    assert "craft: The Craft of Research (book)\n" in out and "(document, a guess)" in out and "Left out: 1 summary." in out and "Would make 2 source files." in out
    assert not (root / "sources").exists()
    assert main([*command, "--write", "craft"]) == 0
    assert "Made 1 source file." in capsys.readouterr().out and [s["key"] for s in read_sources(root)] == ["craft"]
    before = (root / "sources/craft.md").read_bytes()
    assert main([*command, "--write"]) == 0
    assert "There already, and they stay as they are:\n  craft" in capsys.readouterr().out
    sources = {s["key"]: s for s in read_sources(root)}
    assert before == (root / "sources/craft.md").read_bytes() and sources["half-pallets-rules-1"]["data"] == {"type": "document", "title": "Half pallets: rules # 1", "language": "nl"}
    assert main(command) == 0 and "Nothing to change." in capsys.readouterr().out


def test_an_older_bib_file_and_what_cant_be_read(config, capsys):
    (config.root / "a.bib").write_bytes("@book{cafe, title={Caf\u00e9 freight}, year=1998}".encode("cp1252"))
    command = ["-C", str(config.root), "sources", "--from"]
    assert main([*command, str(config.root / "a.bib")]) == 0 and "cafe: Caf\u00e9 freight (book)" in capsys.readouterr().out
    assert main([*command, str(config.root / "no.bib")]) == 1 and "Can't read" in capsys.readouterr().err
    assert main([*command, str(config.root / "ontology.yaml")]) == 1 and "export as CSL JSON" in capsys.readouterr().err
    assert main([*command, str(config.root / "a.bib"), "--check"]) == 2
