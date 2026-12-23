"""The GitHub release's notes come from the changelog (scripts/release_notes.py, run by publish.yml)."""

import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]
spec = importlib.util.spec_from_file_location("release_notes", ROOT / "scripts" / "release_notes.py")
release_notes = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release_notes)

CHANGELOG = """# Changelog

## Unreleased

## 0.3.0 (2027-01-05)

Exports. See [Exports](guides/engineers/exports.md#formats).

### Added

- **Exports.** To CSV
  and JSON.
- **Faster builds.** Twice as fast.

### Changed

- `termloom fmt` keeps comments in the files of a module.

## 0.2.0 (2026-12-12)

Usage rules.
"""


def test_the_notes_of_a_release():
    notes = release_notes.notes(CHANGELOG, "0.3.0")
    assert notes.startswith("Exports. See [Exports](https://mluttikh.github.io/termloom/guides/engineers/exports/#formats).")
    assert "**Added:** Exports; Faster builds.\n" in notes
    assert "**Changed:** `termloom fmt` keeps comments in the files of a module.\n" in notes
    assert "Usage rules" not in notes  # the next version's part
    assert "pip install --upgrade termloom" in notes and "\ntermloom upgrade " in notes and "changelog/" in notes


def test_a_version_the_changelog_has_no_heading_for():
    with pytest.raises(release_notes.NotesError, match="no heading '## 0.4.0"):
        release_notes.notes(CHANGELOG, "0.4.0")


def test_every_release_in_the_changelog_has_notes():
    text = (ROOT / "docs" / "changelog.md").read_text(encoding="utf-8")
    for version in ("0.1.0", "0.2.0"):
        assert release_notes.notes(text, version).count("```") == 2
