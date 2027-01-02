"""Terms and classes to another module (`termloom refactor move`), and the check for a class that stayed behind."""

from __future__ import annotations

import shutil
from pathlib import Path

import pytest

from termloom.apps.cli import main
from termloom.files.config import load_config
from termloom.files.project import load_project
from termloom.services.validate import validate

DEMO = Path(__file__).resolve().parents[1] / "examples/acme-logistics"


@pytest.fixture
def demo(tmp_path):
    shutil.copytree(DEMO, tmp_path / "demo", ignore=shutil.ignore_patterns("dist", ".termloom"))
    return tmp_path / "demo"


def texts(root):
    return {p.relative_to(root).as_posix(): p.read_text() for d in ("vocab", "guide") for p in (root / d).rglob("*") if p.is_file()}


def said(root):
    return sorted((i.rule, i.message) for i in validate(load_project(load_config(root))))


def test_a_term_moves_with_its_narrower_terms_and_classes_and_back_again(demo, capsys):
    before, problems = texts(demo), said(demo)
    assert main(["-C", str(demo), "refactor", "move", "pallet", "--to", "warehousing", "--narrower"]) == 0
    assert "Terms to" in capsys.readouterr().out
    assert (demo / "vocab/warehousing/pallet.ttl").exists() and not (demo / "vocab/shipping/pallet.ttl").exists()
    assert (demo / "vocab/warehousing/_ontology/Pallet.ttl").exists()
    assert not [p for p in said(demo) if p not in problems and p[0] in ("class-other-module", "wrong-folder", "unknown-broader")]
    assert main(["-C", str(demo), "refactor", "move", "Pallet", "--to", "shipping", "--narrower"]) == 0
    assert texts(demo) == before


def test_a_class_that_stays_behind_is_told(demo, capsys):
    assert main(["-C", str(demo), "refactor", "move", "acmeo:Pallet", "--to", "warehousing"]) == 0
    [found] = [m for rule, m in said(demo) if rule == "class-other-module"]
    assert "termloom refactor move" in found and "--to shipping" in found  # where its term is
    capsys.readouterr()
    assert main(["-C", str(demo), *found.split('"')[1].split()[1:]]) == 0  # the command that it gives repairs it
    assert not [m for rule, m in said(demo) if rule == "class-other-module"]


@pytest.mark.parametrize("args, why", [(["pallet", "--to", "nowhere"], "Unknown module"), (["nothing", "--to", "warehousing"], "There is no term"),
                                       (["pallet", "--to", "shipping"], "in that module already")])
def test_what_cannot_move(demo, capsys, args, why):
    before = texts(demo)
    assert main(["-C", str(demo), "refactor", "move", *args]) != 0
    assert why in capsys.readouterr().err
    assert texts(demo) == before
