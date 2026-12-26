"""The questions of the guide that somebody answered with a no.

`termloom guide` and a module's page in the editor ask questions such as "Is every return shipment a shipment?" A yes changes
the ontology. A no is kept in guide/<module>.json, so that nobody is asked again:

    {"is-a": [{"about": ["https://example.org/acme/def/ontology/ReturnShipment",
                         "https://example.org/acme/def/ontology/Shipment"],
               "why": "A return can be a letter."}]}

`why` is optional. An answer about something that is gone, or that needs no question any more, does nothing. The editor
writes the file (editor/guideanswers.js); `dumps` writes the same text.
"""

from __future__ import annotations

import json
import re
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from ..files.config import Config

GUIDE_DIR = "guide"
FILE = re.compile(r"guide/([A-Za-z0-9][A-Za-z0-9_.-]*)\.json")
#: The tasks whose questions can be answered with a no, and how many identifiers each question is about.
QUESTIONS = {"choose-classes": 1, "is-a": 2, "relate-classes": 2}


class GuideFileError(ValueError):
    """A file that can't be read."""


def check(text: str) -> dict[str, list[dict]]:
    """The answers in a file, by task; GuideFileError says what is wrong with it."""
    try:
        found = json.loads(text)
    except ValueError as e:
        raise GuideFileError(f"it isn't JSON: {e}") from e
    if not isinstance(found, dict):
        raise GuideFileError("it isn't an object with a list of answers per task")
    for key, answers in found.items():
        if key not in QUESTIONS:
            raise GuideFileError(f"there is no task '{key}' with questions; there are {', '.join(QUESTIONS)}")
        for a in answers if isinstance(answers, list) else [None]:
            if not (isinstance(a, dict) and "about" in a and set(a) <= {"about", "why"} and isinstance(a["about"], list)
                    and len(a["about"]) == QUESTIONS[key] and all(isinstance(x, str) for x in [*a["about"], a.get("why", "")])):
                raise GuideFileError(f"every answer of {key} needs 'about', a list of {QUESTIONS[key]} identifiers, and "
                                     "can have 'why', a text")
    return found


def dumps(answers: dict[str, list[dict]]) -> str:
    """The file's text, sorted, so that two answers never move a third."""
    tidy = {k: [{"about": a["about"], **({"why": a["why"]} if a.get("why") else {})}
                for a in sorted(answers[k], key=lambda a: " ".join(a["about"]))] for k in sorted(answers) if answers[k]}
    return json.dumps(tidy, ensure_ascii=False, indent=1) + "\n"


def read_guide_files(config: Config) -> dict[str, str]:
    """The files of the project's modules: {guide/<module>.json: text}."""
    paths = [f"{GUIDE_DIR}/{m.id}.json" for m in config.modules]
    return {p: (config.root / p).read_text(encoding="utf-8") for p in paths if (config.root / p).is_file()}
