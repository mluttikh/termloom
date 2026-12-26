import base64
import csv
import io
import json
import shutil
import subprocess
import zipfile
from pathlib import Path

import pytest
from rdflib import Literal, URIRef
from rdflib.namespace import DCTERMS, OWL, SKOS

from termloom.apps.cli import main
from termloom.changes.spreadsheet import VERSION, apply_import, column_help, export, plan_import, read_csv, read_xlsx, write_csv, write_xlsx
from termloom.files.config import load_config
from termloom.files.project import load_project

T = "https://example.org/test/"


def table(sheet):
    return [list(sheet.columns), *[list(r) for r in sheet.rows]]


def cell(tbl, term_id, column, value=None):
    """Read or set a cell of the row of `term_id`."""
    col = tbl[0].index(column)
    row = next(r for r in tbl[1:] if r[0] == term_id)
    if value is not None:
        row[col] = value
    return row[col]


def snapshot(root):
    return {p: p.read_text() for p in sorted(root.rglob("*.ttl"))}


def test_export_shows_the_module_in_tree_order_with_the_columns_of_its_stage(config):
    sheet = export(load_project(config), ["fleet"])
    assert [r[0] for r in sheet.rows] == ["driver", "vehicle", "truck", "van"]
    assert sheet.columns == ["id", "label", "synonyms", "definition", "examples", "scope_note", "usage_rules", "broader", "related",
                             "status", "replaced_by", "experts", "label@nl", "synonyms@nl", "definition@nl", "scope_note@nl", VERSION]
    tbl = table(sheet)
    assert cell(tbl, "truck", "broader") == "Vehicle"  # by name: no other term has it
    assert cell(tbl, "truck", "related") == "Driver"  # a taxonomy has no related column, but a term uses it
    assert cell(tbl, "truck", "label@nl") == "Vrachtwagen"


def test_an_unchanged_sheet_changes_nothing(config):
    before = snapshot(config.root)
    plan = plan_import(load_project(config), table(export(load_project(config), ["fleet"])), "fleet")
    assert (plan.problems, plan.changes, plan.files, plan.unchanged) == ([], [], {}, 4)
    # The same through Excel and CSV files.
    sheet = export(load_project(config), ["fleet"])
    for tbl in (read_xlsx(write_xlsx(sheet)), read_csv(write_csv(sheet))):
        assert tbl == table(sheet)
        assert not plan_import(load_project(config), tbl, "fleet").changes
    assert snapshot(config.root) == before


def test_changed_cells_change_only_those_fields_and_new_rows_become_terms(config):
    truck = config.root / "vocab/fleet/truck.ttl"
    text = truck.read_text()
    assert text.endswith(" .\n")
    truck.write_text(text[:-3] + ' ;\n    skos:exactMatch <https://www.wikidata.org/wiki/Q43193> ;\n'
                     '    skos:note "Kept by the import."@en .\n')
    project = load_project(config)
    tbl = table(export(project, ["fleet"]))
    cell(tbl, "truck", "definition", "A heavy motor vehicle for goods.")
    cell(tbl, "truck", "synonyms", "lorry; HGV")
    cell(tbl, "van", "broader", "")
    cell(tbl, "van", "status", "deprecated")
    cell(tbl, "van", "replaced_by", "Small truck")
    cell(tbl, "driver", "label@nl", "Chauffeur")
    width = len(tbl[0])
    new = dict(zip(tbl[0], [""] * width))
    new.update(label="Small truck", definition="A truck under 7.5 tonnes.", broader="truck", status="")
    tbl.append([new[c] for c in tbl[0]])
    before = snapshot(config.root)
    plan = plan_import(project, tbl, "fleet")
    assert plan.problems == []
    assert [c.sentence for c in plan.changes] == [
        "Driver: name (nl) changed", "Truck: other names, definition changed",
        "Van: broader term, status, replacement changed", "New term: Small truck (small-truck)"]
    assert plan.message == "Import a spreadsheet: change 3 terms and add 1 term"
    apply_import(plan)
    after = snapshot(config.root)
    assert sorted(p.name for p in after if after[p] != before.get(p)) == ["driver.ttl", "small-truck.ttl", "truck.ttl", "van.ttl"]
    g = load_project(load_config(config.root)).data
    t, v, s = URIRef(T + "truck"), URIRef(T + "van"), URIRef(T + "small-truck")
    assert set(g.objects(t, SKOS.altLabel)) == {Literal("lorry", lang="en"), Literal("HGV", lang="en")}
    assert (t, SKOS.exactMatch, URIRef("https://www.wikidata.org/wiki/Q43193")) in g
    assert (t, SKOS.note, Literal("Kept by the import.", lang="en")) in g
    assert (v, SKOS.topConceptOf, URIRef(T + "fleet")) in g and not list(g.objects(v, SKOS.broader))
    assert (v, OWL.deprecated, Literal(True)) in g and (v, DCTERMS.isReplacedBy, s) in g
    assert (s, SKOS.broader, t) in g and (s, SKOS.prefLabel, Literal("Small truck", lang="en")) in g
    # The changed files are as `termloom fmt` writes them, and a new export is clean.
    assert main(["-C", str(config.root), "fmt", "--check"]) == 0
    assert not plan_import(load_project(load_config(config.root)), table(export(load_project(config), ["fleet"])), "fleet").changes


def test_usage_rules_are_one_per_line_and_older_sheets_still_import(config):
    truck = config.root / "vocab/fleet/truck.ttl"
    text = truck.read_text()
    truck.write_text("@prefix cmns-av: <https://www.omg.org/spec/Commons/AnnotationVocabulary/> .\n" + text[:-3] +
                     ' ;\n    cmns-av:usageNote "Count trucks, not vans,\\nfor fleet size."@en, "Ask which trucks."@en .\n')
    project = load_project(config)
    tbl = table(export(project, ["fleet"]))
    assert cell(tbl, "truck", "usage_rules") == "Ask which trucks.\nCount trucks, not vans, for fleet size."
    assert not plan_import(project, tbl, "fleet").changes  # the line break in the file isn't a change
    old = [[c for c, k in zip(row, tbl[0]) if k != "usage_rules"] for row in tbl]  # a sheet from termloom 0.1
    old_van = old[[r[0] for r in old].index("van")]
    van = table(export(project, ["fleet"]))
    assert old_van[-1] == cell(van, "van", VERSION)  # without usage rules, the checksum is the same as before
    assert not plan_import(project, old, "fleet").changes
    cell(tbl, "truck", "usage_rules", "Count trucks, not vans, for fleet size.\r\nAsk whether trucks are owned or hired.")
    cell(tbl, "van", "usage_rules", "Use Van, not Truck, for city deliveries; it fits the low-emission zones.")
    plan = plan_import(project, tbl, "fleet")
    assert [c.sentence for c in plan.changes] == ["Truck: usage rules changed", "Van: usage rules changed"]
    apply_import(plan)
    g = load_project(load_config(config.root)).data
    from termloom.files.namespaces import CMNS_AV
    assert {str(o) for o in g.objects(URIRef(T + "truck"), CMNS_AV.usageNote)} == {
        "Count trucks, not vans,\nfor fleet size.", "Ask whether trucks are owned or hired."}  # unchanged: kept as written
    assert [str(o) for o in g.objects(URIRef(T + "van"), CMNS_AV.usageNote)] == [
        "Use Van, not Truck, for city deliveries; it fits the low-emission zones."]


def test_a_term_changed_after_the_export_is_not_overwritten(config):
    tbl = table(export(load_project(config), ["fleet"]))
    van = config.root / "vocab/fleet/van.ttl"
    van.write_text(van.read_text().replace("A small motor vehicle", "A light motor vehicle"))
    cell(tbl, "van", "synonyms", "delivery van")
    cell(tbl, "truck", "synonyms", "lorry; HGV")  # truck didn't change since: fine
    plan = plan_import(load_project(config), tbl, "fleet")
    assert len(plan.problems) == 1 and "Row 5 (Van): the term was changed after this sheet was made" in plan.problems[0]
    assert plan.files == {}
    # Rows that change nothing are fine even when the term changed in the meantime.
    tbl = table(export(load_project(config), ["fleet"]))
    assert plan_import(load_project(config), tbl, "fleet").problems == []


def test_mistakes_are_listed_and_nothing_is_written(config):
    tbl = table(export(load_project(config), ["fleet"]))
    cell(tbl, "vehicle", "broader", "Van")  # Van is under Vehicle: a loop
    cell(tbl, "truck", "related", "Spaceship")
    cell(tbl, "driver", "status", "finished")
    cell(tbl, "van", "label", "")
    tbl[0].append("notes")
    plan = plan_import(load_project(config), tbl, "fleet")
    assert plan.files == {}
    assert plan.notes == ["The column 'notes' isn't one termloom knows, so it was left out."]
    text = "\n".join(plan.problems)
    assert "unknown term 'Spaceship' in 'related'" in text
    assert "unknown status 'finished'" in text
    assert "Row 5 (Van): the name can't be empty." in text
    assert "loop: Van → Vehicle → Van" in text or "loop: Vehicle → Van → Vehicle" in text


def test_the_cli_exports_and_imports(config, capsys, tmp_path):
    out = tmp_path / "fleet.csv"
    assert main(["-C", str(config.root), "export-sheet", "--module", "fleet", "-o", str(out)]) == 0
    text = out.read_text(encoding="utf-8-sig").replace("A person who operates a vehicle.", "Someone who drives.")
    out.write_text(text.replace(",", ";"), encoding="utf-8")  # as Excel saves CSV in many countries
    assert main(["-C", str(config.root), "import-sheet", str(out), "--dry-run"]) == 0
    assert "Driver: definition changed" in capsys.readouterr().out
    assert "Someone" not in (config.root / "vocab/fleet/driver.ttl").read_text()
    assert main(["-C", str(config.root), "import-sheet", str(out)]) == 0
    assert "Someone who drives." in (config.root / "vocab/fleet/driver.ttl").read_text()


def test_a_spreadsheet_that_isnt_there_is_said_plainly(config, capsys):
    (config.root / "patterns").mkdir(exist_ok=True)
    (config.root / "patterns/by-size.yaml").write_text("title: By size\n")
    for command in (["import-sheet", "nope.csv"], ["new-from-pattern", "by-size", "nope.csv"]):
        assert main(["-C", str(config.root), *command]) == 1
        assert capsys.readouterr().err == "Can't read nope.csv: there is no such file.\n"
    assert main(["-C", str(config.root), "import-sheet", str(config.root)]) == 1  # a folder
    assert "Can't read" in capsys.readouterr().err


def test_import_csv_says_when_it_cannot_read_the_file(project_dir, capsys):
    excel, old = project_dir / "terms.xlsx", project_dir / "old.csv"
    excel.write_bytes(b"PK\x03\x04\x14\x00\x08\x08\xff\xfe\x00")
    old.write_bytes("label,definition\nCafé,A place\n".encode("cp1252"))
    for file, why in ((project_dir / "nope.csv", "there is no such file."), (project_dir, "."), (excel, "it isn't a CSV file in UTF-8."),
                      (old, "In Excel, save it as 'CSV UTF-8'.")):
        assert main(["-C", str(project_dir), "import-csv", str(file)]) == 2
        err = capsys.readouterr().err
        assert err.startswith(f"Error: Can't read {file}: ") and why in err and err.count("\n") == 1


def test_import_csv_reads_every_column_it_promises_and_names_the_others(project_dir, capsys):
    """scope_note@nl and experts were in the documentation, and left out without a word."""
    file = project_dir / "terms.csv"
    file.write_text('id,module,label,label@nl,scope_note,scope_note@nl,usage_rules@nl,examples@nl,experts,colour,definition@\n'
                    'ferry,fleet,Ferry,Veerboot,Not a tug.,Geen sleepboot.,"Tel elke afvaart.\nTel geen proefvaart.",De pont,@ana; @acme/fleet,x,\n',
                    encoding="utf-8")
    assert main(["-C", str(project_dir), "import-csv", str(file)]) == 0
    out = capsys.readouterr().out
    assert "import-csv doesn't know these columns: colour, definition@." in out
    text = (project_dir / "vocab/fleet/ferry.ttl").read_text(encoding="utf-8")
    for part in ('"Geen sleepboot."@nl', '"Tel elke afvaart."@nl', '"Tel geen proefvaart."@nl', '"De pont"@nl',
                 "<https://github.com/ana>", "<https://github.com/orgs/acme/teams/fleet>"):
        assert part in text, part
    file.write_text("id,module,label,experts\ntug,fleet,Tug,Ana Ops\n", encoding="utf-8")
    assert main(["-C", str(project_dir), "import-csv", str(file)]) == 2
    assert "tug: 'Ana Ops' is no expert." in capsys.readouterr().err
    file.write_text("id,module,label\ntug,fleet,Tug\n", encoding="utf-8")
    assert main(["-C", str(project_dir), "import-csv", str(file)]) == 0
    assert "doesn't know" not in capsys.readouterr().out


def test_links_to_other_vocabularies_and_codes_in_a_spreadsheet(config, capsys):
    root, more = config.root, URIRef("https://elsewhere.example/fleet?id=7")
    before = table(export(load_project(config), ["fleet"]))
    assert not {"exact_match", "close_match"} & set(before[0])  # only where a term has one
    scheme = root / "vocab/fleet/_scheme.ttl"
    scheme.write_text(scheme.read_text() + '\nt:fleet-codes a <http://www.w3.org/2000/01/rdf-schema#Datatype> ;\n'
                      '    <http://www.w3.org/2000/01/rdf-schema#label> "Fleet codes"@en .\n')
    file = root / "more.csv"
    file.write_text("id,module,label,exactMatch,close_match,codes\n"
                    f"ferry,fleet,Ferry,schema:BoatTrip,{more}; dcterms:Agent,FER (Fleet codes); F\n", encoding="utf-8")
    assert main(["-C", str(root), "import-csv", str(file)]) == 0
    assert "doesn't know" not in capsys.readouterr().out
    ferry, agent = URIRef(T + "ferry"), URIRef("http://purl.org/dc/terms/Agent")
    project = load_project(load_config(root))
    assert list(project.data.objects(ferry, SKOS.exactMatch)) == [URIRef("https://schema.org/BoatTrip")]
    assert set(project.data.objects(ferry, SKOS.closeMatch)) == {more, agent}
    assert set(project.data.objects(ferry, SKOS.notation)) == {Literal("FER", datatype=URIRef(T + "fleet-codes")), Literal("F")}
    # In the round trip: the same cells back, and only what changes is written.
    tbl = table(export(project, ["fleet"]))
    assert cell(tbl, "ferry", "exact_match") == "schema:BoatTrip"
    assert cell(tbl, "ferry", "close_match") == f"dcterms:Agent; {more}"
    assert "broad_match" not in tbl[0]
    cell(tbl, "ferry", "exact_match", "https://schema.org/BoatTrip")  # another way to write the same
    assert not plan_import(project, tbl, "fleet").changes
    cell(tbl, "ferry", "close_match", "dcterms:Agent")
    cell(tbl, "truck", "exact_match", "schema:Vehicle")
    plan = plan_import(project, tbl, "fleet")
    assert not plan.problems and sorted(c.sentence for c in plan.changes) == ["Ferry: close match changed", "Truck: exact match changed"]
    apply_import(plan)
    g = load_project(load_config(root)).data
    assert list(g.objects(ferry, SKOS.closeMatch)) == [agent] and list(g.objects(ferry, SKOS.exactMatch))
    assert list(g.objects(URIRef(T + "truck"), SKOS.exactMatch)) == [URIRef("https://schema.org/Vehicle")]
    cell(tbl, "van", "exact_match", "nope:Van")
    assert "in 'exact_match': nope:Van" in plan_import(load_project(load_config(root)), tbl, "fleet").problems[-1]
    for row, why in (("tug,fleet,Tug,nope:Tug,", "'nope:Tug' is not a web address"), ("tug,fleet,Tug,,T (Tug codes)", "no code system 'Tug codes'")):
        file.write_text(f"id,module,label,exact_match,codes\n{row}\n", encoding="utf-8")
        assert main(["-C", str(root), "import-csv", str(file)]) == 2
        assert why in capsys.readouterr().err and not (root / "vocab/fleet/tug.ttl").exists()


def test_excel_files_saved_by_excel_are_read():
    """Excel writes shared strings, numbers and skips empty cells; the reader copes."""
    sheet = ('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
             '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>'
             '<row r="3"><c r="A3"><v>42</v></c><c r="B3" t="str"><v>x</v></c><c r="C3" t="s"><v>2</v></c></row>'
             '</sheetData></worksheet>')
    shared = ('<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>id</t></si>'
              '<si><r><t>la</t></r><r><t>bel</t></r></si><si><t>Ünïcode &amp; more</t></si></sst>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("xl/workbook.xml", '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                   'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
                   '<sheet name="A" sheetId="1" r:id="rId3"/></sheets></workbook>')
        z.writestr("xl/_rels/workbook.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="rId3" Type="x" Target="/xl/worksheets/data.xml"/></Relationships>')
        z.writestr("xl/sharedStrings.xml", shared)
        z.writestr("xl/worksheets/data.xml", sheet)
    assert read_xlsx(buf.getvalue()) == [["id", "", "label"], [], ["42", "x", "Ünïcode & more"]]


# -- the browser editor reads and writes the same sheets -------------------------------------------------

# A term as an import brings it: two definitions and two scope notes in English (SKOS allows it; the editor warns),
# a Dutch scope note, and two replacements (a term split in two).
SEVERAL = """@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix t: <https://example.org/test/> .

t:lorry a skos:Concept ;
    skos:prefLabel "Lorry"@en ;
    skos:definition "A large goods vehicle."@en, "A truck, in British English."@en ;
    skos:scopeNote "Includes tippers."@en, "Excludes vans; use Van."@en, "Omvat kippers."@nl ;
    skos:inScheme t:fleet ;
    skos:broader t:vehicle ;
    dcterms:isReplacedBy t:truck, t:van .
"""


def with_several(config):
    (config.root / "vocab" / "fleet" / "lorry.ttl").write_text(SEVERAL)
    return load_config(config.root)


def allowing_several_scope_notes(config):
    """The project's rule for scope notes turned off (sh:deactivated): a term may have several in a language."""
    shapes = config.root / "shapes" / "vocabulary.ttl"
    text = shapes.read_text()
    shapes.write_text(text.replace("shapes:OneScopeNotePerLanguage\n    sh:path skos:scopeNote ;",
                                   "shapes:OneScopeNotePerLanguage\n    sh:path skos:scopeNote ;\n    sh:deactivated true ;"))
    assert shapes.read_text() != text
    return load_config(config.root)


def test_where_several_scope_notes_are_allowed_each_line_is_one(config):
    config = allowing_several_scope_notes(with_several(config))
    project = load_project(config)
    tbl = table(export(project, ["fleet"]))
    assert cell(tbl, "lorry", "definition") == "A large goods vehicle.\nA truck, in British English."  # one per language: as before
    cell(tbl, "truck", "scope_note", "Not vans.\nIncludes tractor units.")  # had none: two now
    new = dict.fromkeys(tbl[0], "")
    new.update(label="Tipper", broader="Truck", scope_note="Includes dumpers.\nNot for skips.", definition="A truck that tips.\nIt has a bed.")
    tbl.append([new[c] for c in tbl[0]])
    plan = plan_import(project, tbl, "fleet")
    assert not plan.problems, plan.problems
    apply_import(plan)
    g = load_project(load_config(config.root)).data
    assert sorted(map(str, g.objects(URIRef(T + "truck"), SKOS.scopeNote))) == ["Includes tractor units.", "Not vans."]
    assert sorted(map(str, g.objects(URIRef(T + "tipper"), SKOS.scopeNote))) == ["Includes dumpers.", "Not for skips."]
    assert [str(x) for x in g.objects(URIRef(T + "tipper"), SKOS.definition)] == ["A truck that tips.\nIt has a bed."]


def test_several_definitions_scope_notes_and_replacements_each_on_a_line(config):
    config = with_several(config)
    project = load_project(config)
    before = snapshot(config.root)
    tbl = table(export(project, ["fleet"]))
    assert cell(tbl, "lorry", "definition") == "A large goods vehicle.\nA truck, in British English."
    assert cell(tbl, "lorry", "scope_note") == "Excludes vans; use Van.\nIncludes tippers."
    assert cell(tbl, "lorry", "scope_note@nl") == "Omvat kippers."
    assert cell(tbl, "lorry", "replaced_by") == "Truck; Van"
    plan = plan_import(project, tbl, "fleet")
    assert not plan.problems and not plan.changes  # unchanged: nothing lost, nothing written
    cell(tbl, "lorry", "scope_note", "Excludes vans; use Van.\nIncludes tippers and other dump trucks.")
    cell(tbl, "lorry", "scope_note@nl", "Omvat kippers en andere kiepwagens.")
    cell(tbl, "lorry", "replaced_by", "Truck")
    cell(tbl, "truck", "scope_note@nl", "Niet voor bestelbussen.")
    plan = plan_import(project, tbl, "fleet")
    assert not plan.problems, plan.problems
    assert sorted(c.sentence for c in plan.changes) == [
        "Lorry: scope note, replacement, scope note (nl) changed", "Truck: scope note (nl) changed"]
    apply_import(plan)
    g = load_project(load_config(config.root)).data
    lorry = URIRef(T + "lorry")
    assert sorted(str(o) for o in g.objects(lorry, SKOS.scopeNote)) == [
        "Excludes vans; use Van.", "Includes tippers and other dump trucks.", "Omvat kippers en andere kiepwagens."]
    assert len(list(g.objects(lorry, SKOS.definition))) == 2  # untouched
    assert list(g.objects(lorry, DCTERMS.isReplacedBy)) == [URIRef(T + "truck")]
    assert Literal("Niet voor bestelbussen.", lang="nl") in set(g.objects(URIRef(T + "truck"), SKOS.scopeNote))
    assert set(snapshot(config.root)) == set(before)


def test_a_new_row_may_name_several_replacements_and_a_scope_note_in_another_language(config):
    project = load_project(config)
    tbl = table(export(project, ["fleet"]))
    new = dict.fromkeys(tbl[0], "")
    new.update(label="Old vehicle", status="deprecated", replaced_by="Truck; Van", **{"scope_note@nl": "Niet meer gebruiken."})
    tbl.append([new[c] for c in tbl[0]])
    plan = plan_import(project, tbl, "fleet")
    assert not plan.problems, plan.problems
    apply_import(plan)
    g = load_project(load_config(config.root)).data
    old = URIRef(T + "old-vehicle")
    assert set(g.objects(old, DCTERMS.isReplacedBy)) == {URIRef(T + "truck"), URIRef(T + "van")}
    assert list(g.objects(old, SKOS.scopeNote)) == [Literal("Niet meer gebruiken.", lang="nl")]


ROOT = Path(__file__).parent.parent
needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="needs Node.js")


def test_search_only_names_have_a_column_from_the_thesaurus_stage(config):
    assert "search_names" not in export(load_project(config), ["fleet"]).columns  # a taxonomy
    yaml = config.root / "ontology.yaml"
    yaml.write_text(yaml.read_text().replace("stage: taxonomy", "stage: thesaurus"))
    config = load_config(config.root)
    project = load_project(config)
    old = table(export(project, ["fleet"]))
    assert old[0][:4] == ["id", "label", "synonyms", "search_names"] and "search_names@nl" in old[0]
    without = [[c for c, k in zip(row, old[0]) if not k.startswith("search_names")] for row in old]  # a sheet from 0.4
    assert not plan_import(project, without, "fleet").changes and not plan_import(project, without, "fleet").problems
    tbl = [list(r) for r in old]
    cell(tbl, "truck", "search_names", "truk; trukc")
    cell(tbl, "truck", "search_names@nl", "vrachtwagon")
    new = dict.fromkeys(tbl[0], "")
    new.update(label="Small truck", broader="truck", search_names="smal truck", **{"search_names@nl": "kleine vrachtwagon"})
    tbl.append([new[c] for c in tbl[0]])
    plan = plan_import(project, tbl, "fleet")
    assert [c.sentence for c in plan.changes] == ["Truck: search-only names, search-only names (nl) changed",
                                                    "New term: Small truck (small-truck)"]
    apply_import(plan)
    g = load_project(load_config(config.root)).data
    assert set(g.objects(URIRef(T + "truck"), SKOS.hiddenLabel)) == {
        Literal("truk", lang="en"), Literal("trukc", lang="en"), Literal("vrachtwagon", lang="nl")}
    assert set(g.objects(URIRef(T + "small-truck"), SKOS.hiddenLabel)) == {
        Literal("smal truck", lang="en"), Literal("kleine vrachtwagon", lang="nl")}
    assert cell(table(export(load_project(load_config(config.root)), ["fleet"])), "truck", "search_names") == "truk; trukc"


def test_notes_have_columns_when_a_term_has_one_and_import_when_given(config):
    project = load_project(config)
    tbl = table(export(project, ["fleet"]))
    assert not {"note", "history_note", "editorial_note"} & set(tbl[0])  # no term has notes
    for col in ("note", "history_note", "editorialNote"):  # added by hand; editorialNote as SKOS calls it
        tbl[0].insert(-1, col)
        for row in tbl[1:]:
            row.insert(-1, "")
    cell(tbl, "truck", "note", "Counted per axle in the toll data.\nSee the fleet report.")
    cell(tbl, "truck", "history_note", "Called lorry until 2021.")
    cell(tbl, "van", "editorialNote", "Ask whether pick-ups count.")
    plan = plan_import(project, tbl, "fleet")
    assert [c.sentence for c in plan.changes] == ["Truck: notes, history notes changed", "Van: notes for editors changed"]
    apply_import(plan)
    project = load_project(load_config(config.root))
    g = project.data
    assert {str(o) for o in g.objects(URIRef(T + "truck"), SKOS.note)} == {"Counted per axle in the toll data.", "See the fleet report."}
    assert [str(o) for o in g.objects(URIRef(T + "van"), SKOS.editorialNote)] == ["Ask whether pick-ups count."]
    again = table(export(project, ["fleet"]))
    at = again[0].index("experts")  # now a term has them: after the other columns of the main language
    assert again[0][at + 1:at + 4] == ["note", "history_note", "editorial_note"]
    assert cell(again, "truck", "history_note") == "Called lorry until 2021."


def test_sources_one_per_line_a_web_address_is_a_link(config):
    project = load_project(config)
    tbl = table(export(project, ["fleet"]))
    assert "sources" not in tbl[0]
    tbl[0].insert(-1, "source")  # as one would type it
    for row in tbl[1:]:
        row.insert(-1, "")
    cell(tbl, "truck", "source", "EU Directive 96/53/EC\nhttps://en.wikipedia.org/wiki/Truck")
    plan = plan_import(project, tbl, "fleet")
    assert [c.sentence for c in plan.changes] == ["Truck: sources changed"]
    apply_import(plan)
    project = load_project(load_config(config.root))
    assert set(project.data.objects(URIRef(T + "truck"), DCTERMS.source)) == {
        Literal("EU Directive 96/53/EC"), URIRef("https://en.wikipedia.org/wiki/Truck")}
    again = table(export(project, ["fleet"]))
    assert cell(again, "truck", "sources") == "EU Directive 96/53/EC\nhttps://en.wikipedia.org/wiki/Truck"
    cell(again, "truck", "sources", "https://en.wikipedia.org/wiki/Truck")  # one removed, the other left as it is
    apply_import(plan_import(project, again, "fleet"))
    assert list(load_project(load_config(config.root)).data.objects(URIRef(T + "truck"), DCTERMS.source)) == [
        URIRef("https://en.wikipedia.org/wiki/Truck")]


def run_js(config, read=()):
    from termloom.model.project_data import editor_settings, snapshot

    payload = {"settings": editor_settings(config, "local"), "files": snapshot(config)["files"],
               "read": [base64.b64encode(b).decode() for b in read]}
    r = subprocess.run(["node", str(ROOT / "tests" / "js" / "sheet_parity.mjs")], input=json.dumps(payload),
                       capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


def _edited(tbl):
    tbl = [list(r) for r in tbl]
    cols = tbl[0]
    row = lambda i: next(r for r in tbl[1:] if r[0] == i)  # noqa: E731
    for i, col, value in [("truck", "definition", "A heavy motor vehicle for goods."), ("truck", "synonyms", "lorry; HGV"),
                          ("van", "broader", ""), ("van", "status", "Deprecated"), ("van", "replaced_by", "Small truck"),
                          ("driver", "label@nl", "Chauffeur"), ("driver", "related", "Truck"),
                          ("vehicle", "synonyms@nl", "vervoermiddel"),
                          ("truck", "usage_rules", "Count trucks, not vans, for fleet size; vans are counted apart.\n"
                                                   "Ask whether 'trucks' means owned or hired ones.")]:
        row(i)[cols.index(col)] = value
    new = dict.fromkeys(cols, "")
    new.update(label="Small truck", definition="A truck under 7.5 tonnes.", broader="truck", synonyms="pickup",
               usage_rules="Use Small truck, not Van, for vehicles with a tipper.",
               **{"label@nl": "Kleine vrachtwagen"})
    tbl.append([new[c] for c in cols])
    return tbl


@needs_node
@pytest.mark.parametrize("which", ["test-project", "demo", "several"])
def test_the_browser_and_termloom_read_each_others_files(which, config):
    if which == "demo":
        config = load_config(ROOT / "examples" / "acme-logistics")
    if which == "several":
        config = with_several(config)
    project = load_project(config)
    tables = {m.id: table(export(project, [m.id])) for m in config.modules}
    tables["*"] = table(export(project))
    xlsx = write_xlsx(export(project), column_help(config))
    tricky = export(project)
    tricky.rows = [[text] * len(tricky.columns) for text in FORMULAS]
    js = run_js(config, read=[xlsx, write_csv(export(project)), write_csv(tricky)])
    assert js["read"] == [tables["*"], tables["*"], table(tricky)]
    for key, tbl in tables.items():
        assert [js["sheets"][key]["columns"], *js["sheets"][key]["rows"]] == tbl, key  # in V8 as in Node.js
        assert read_xlsx(base64.b64decode(js["xlsx"][key])) == tbl
        assert read_csv(js["csv"][key].encode()) == tbl


def planned(config, tbl, module):
    """What importing the table does: the plan, and its files by their path in the project."""
    plan = plan_import(load_project(config), tbl, module)
    return plan, {p.relative_to(config.root).as_posix(): text for p, text in plan.files.items()}


def test_an_import_changes_a_file_per_term_or_nothing(config):
    tbl = _edited(table(export(load_project(config), ["fleet"])))
    plan, files = planned(config, tbl, "fleet")
    assert not plan.problems and len(files) == 5
    assert plan.message == "Import a spreadsheet: change 4 terms and add 1 term"
    tbl[1][tbl[0].index("broader")] = "Nothing like it"
    plan, files = planned(config, tbl, "fleet")
    assert "unknown term 'Nothing like it'" in plan.problems[0] and not files


def test_a_cell_with_several_values_changes_only_those_that_differ(config):
    config = with_several(config)
    tbl = table(export(load_project(config), ["fleet"]))
    for column, value in [("scope_note", "Excludes vans; use Van.\nIncludes tippers and dump trucks."), ("scope_note@nl", "Omvat kiepwagens."), ("replaced_by", "Van")]:
        cell(tbl, "lorry", column, value)
    new = dict.fromkeys(tbl[0], "")
    new.update(label="Old truck", status="deprecated", replaced_by="Truck; Lorry", **{"scope_note@nl": "Oud."})
    plan, files = planned(config, [*tbl, [new[c] for c in tbl[0]]], "fleet")
    assert not plan.problems and sorted(files) == ["vocab/fleet/lorry.ttl", "vocab/fleet/old-truck.ttl"]
    assert "dcterms:isReplacedBy t:lorry,\n        t:truck" in files["vocab/fleet/old-truck.ttl"] and "owl:deprecated true" in files["vocab/fleet/old-truck.ttl"]


def test_codes_and_groups_in_the_demos_sheet():
    config = load_config(ROOT / "examples" / "acme-logistics")
    tbl = table(export(load_project(config), ["shipping"]))
    # Codes: changed, the same written otherwise, on a new term, and in a system that doesn't exist.
    coded = [list(r) for r in tbl]
    cell(coded, "road-transport", "codes", "RD (transport-codes); R")
    cell(coded, "rail-transport", "codes", "RAIL (Vervoerscodes)")
    new = dict.fromkeys(coded[0], "")
    new.update(label="Pipeline transport", broader="Transport mode", codes="PIPE (Transport codes)")
    plan, files = planned(config, [*coded, [new[c] for c in coded[0]]], "shipping")
    assert not plan.problems and sorted(files) == ["vocab/shipping/pipeline-transport.ttl", "vocab/shipping/road-transport.ttl"]
    cell(coded, "road-transport", "codes", "X (Lorry codes)")
    assert "unknown code system 'Lorry codes'" in planned(config, coded, "shipping")[0].problems[0]
    # Groups: in their own files, an ordered one keeping its order; by name or identifier; one that doesn't exist.
    for term, value in [("parcel", "Load carriers; Customer tracking"), ("pallet", ""), ("shipment", "customer-tracking; Warehouse flow")]:
        cell(tbl, term, "groups", value)
    new = dict.fromkeys(tbl[0], "")
    new.update(label="Crate", broader="Shipping unit", groups="acme:load-carriers")
    plan, files = planned(config, [*tbl, [new[c] for c in tbl[0]]], "shipping")
    assert not plan.problems
    assert sorted(files) == ["vocab/shipping/_groups/load-carriers.ttl", "vocab/shipping/crate.ttl", "vocab/warehousing/_groups/warehouse-flow.ttl"]
    assert "acme:crate,\n        acme:euro-pallet,\n        acme:parcel ." in files["vocab/shipping/_groups/load-carriers.ttl"]
    assert "acme:dispatch acme:shipment )" in files["vocab/warehousing/_groups/warehouse-flow.ttl"]
    cell(tbl, "parcel", "groups", "Loading docks")
    assert "there is no group 'Loading docks' in 'groups'" in planned(config, tbl, "shipping")[0].problems[0]


def test_rows_may_move_terms_around_each_other(config):
    """Truck goes under Van, which was beside it, and Vehicle under Truck: fine together only if no loop is left."""
    tbl = table(export(load_project(config), ["fleet"]))
    cell(tbl, "vehicle", "broader", "Truck")
    cell(tbl, "truck", "broader", "")
    plan, files = planned(config, tbl, "fleet")
    assert not plan.problems and "skos:broader t:truck" in files["vocab/fleet/vehicle.ttl"]
    cell(tbl, "truck", "broader", "Van")
    assert planned(config, tbl, "fleet")[0].problems == ["The broader terms would make a loop: Truck → Van → Vehicle → Truck."]


def test_a_new_row_never_takes_the_place_of_a_file_that_cant_be_read(config):
    (config.root / "vocab/fleet/tipper.ttl").write_text("this isn't Turtle")
    tbl = table(export(load_project(config), ["fleet"]))
    new = dict.fromkeys(tbl[0], "")
    new.update(label="Tipper")
    plan, _ = planned(config, [*tbl, [new[c] for c in tbl[0]]], "fleet")
    assert "vocab/fleet/tipper.ttl already exists" in plan.problems[0]


def test_a_rename_in_a_sheet_says_that_the_old_name_goes(config):
    """The sheet lists the other names itself, so an import doesn't add the old name to them; it says so."""
    project = load_project(config)
    goes = "Truck: name changed. The name \"Truck\" goes; to keep it as another name, add it to 'synonyms'"
    tables, expected = [], []
    for label, synonyms, sentence in [("Heavy truck", None, goes), ("TRUCK", None, "Truck: name changed"),
                                      ("Heavy truck", "lorry; Truck", "Truck: name, other names changed")]:
        tbl = table(export(project, ["fleet"]))
        cell(tbl, "truck", "label", label)
        if synonyms:
            cell(tbl, "truck", "synonyms", synonyms)
        tables.append(tbl)
        expected.append([sentence])
    tables.append([["id", "label"], ["truck", "Heavy truck"]])  # a sheet without the other names: they stay as they are
    expected.append([goes])
    tables.append([["id", "label"], ["truck", "Lorry"]])
    expected.append([goes])
    assert [[c.sentence for c in plan_import(project, t, "fleet").changes] for t in tables] == expected


def test_a_new_name_leaves_the_other_names(config):
    """Truck becomes Lorry, one of its other names: the cell with those didn't change, and it isn't both."""
    tbl = table(export(load_project(config), ["fleet"]))
    assert "lorry" in cell(tbl, "truck", "synonyms")
    cell(tbl, "truck", "label", "Lorry")
    _, files = planned(config, tbl, "fleet")
    assert 'skos:prefLabel "Lorry"@en' in files["vocab/fleet/truck.ttl"] and '"lorry"@en' not in files["vocab/fleet/truck.ttl"]


def test_the_website_offers_each_module_as_a_spreadsheet(config, tmp_path_factory):
    from termloom.publishing.site import SiteBuilder

    out = tmp_path_factory.mktemp("site")
    SiteBuilder(load_project(config), out).build()
    assert 'href="../downloads/fleet.xlsx" download' in (out / "m" / "fleet.html").read_text()
    assert read_xlsx((out / "downloads" / "fleet.xlsx").read_bytes()) == table(export(load_project(config), ["fleet"]))


def test_csv_import_reads_search_only_names(config, tmp_path):
    from termloom.changes.authoring import import_csv

    csv = tmp_path / "terms.csv"
    csv.write_text("label,module,search_names,hiddenLabel@nl\nTractor unit,fleet,tractor; tracter,trekker\n", encoding="utf-8")
    import_csv(config, csv)
    g = load_project(load_config(config.root)).data
    assert set(g.objects(URIRef(T + "tractor-unit"), SKOS.hiddenLabel)) == {
        Literal("tractor", lang="en"), Literal("tracter", lang="en"), Literal("trekker", lang="nl")}


FORMULAS = ["=HYPERLINK(1)", "+31", "-20 degrees", "@home", "'=quoted", "''-twice", "'plain", "it's = fine", "\t=x"]


def test_a_csv_cell_never_starts_a_formula_and_reads_back_exactly(config):
    sheet = export(load_project(config), ["fleet"])
    at = sheet.columns.index("definition")
    sheet.rows = [[*sheet.rows[0][:at], text, *sheet.rows[0][at + 1:]] for text in FORMULAS]
    data = write_csv(sheet)
    raw = list(csv.reader(io.StringIO(data.decode("utf-8-sig"), newline="")))
    assert not [c for row in raw for c in row if c[:1] in ("=", "+", "-", "@", "\t")]
    assert [row[at] for row in read_csv(data)[1:]] == FORMULAS


def test_the_websites_csv_has_no_formulas(config, tmp_path):
    from termloom.publishing.site import SiteBuilder

    truck = config.root / "vocab/fleet/truck.ttl"
    truck.write_text(truck.read_text().replace('"lorry"@en', '"=HYPERLINK(1)"@en'))
    builder = SiteBuilder(load_project(config), tmp_path / "site")
    builder.build()
    assert "'=HYPERLINK(1)" in next((tmp_path / "site/downloads").glob("*.csv")).read_text()


@pytest.mark.parametrize(("part", "old", "new", "says"), [
    ("xl/workbook.xml", b"<sheet ", b"<other ", "it has no sheet"),
    ("xl/worksheets/sheet1.xml", b'r="A1"', b'r="1"', "a cell is called '1'"),
])
def test_a_damaged_workbook_gets_a_message(part, old, new, says):
    from termloom.changes.spreadsheet import Sheet, SheetError

    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(write_xlsx(Sheet(["id"], [["truck"]])))) as good, zipfile.ZipFile(out, "w") as bad:
        for name in good.namelist():
            data = good.read(name)
            if name == part:
                assert old in data
                data = data.replace(old, new)
            bad.writestr(name, data)
    with pytest.raises(SheetError, match=says):
        read_xlsx(out.getvalue())
