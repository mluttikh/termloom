"""The competency questions and test cards of the modules: reading questions/<module>.yaml, and the example data that
questions use. pipeline.py runs them."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path

import yaml

from .config import Config

QUESTIONS_DIR = "questions"


@dataclass
class Question:
    module: str
    file: str
    question: str
    query: str = ""
    expect: str | list = "some"  # "some", "none", or a list of identifiers that must be among the answers
    data: list[str] = field(default_factory=list)  # example data files, relative to the project
    phrasings: list[str] = field(default_factory=list)  # other ways people ask it (2-4 is plenty)
    onboarding: bool = False  # a good first question for someone new to the module


def _question_files(cfg: Config, problems: list[str], texts: Mapping[str, str | Path] | None = None):
    """(module id, file, [items]) for each questions file that can be read; problems with the others.
    `texts`: the files' texts by name (as at a Git revision), instead of those on disk."""
    folder = cfg.root / QUESTIONS_DIR
    if texts is None:
        if not folder.is_dir():
            return
        texts = {p.name: p for p in folder.glob("*.y*ml")}
    modules = {m.id for m in cfg.modules}
    for name in sorted(texts):
        stem = name.rsplit(".", 1)[0]
        rel = f"{QUESTIONS_DIR}/{name}"
        if stem not in modules:
            problems.append(f"{rel}: there is no module '{stem}'; name the file after a module's id.")
            continue
        text = texts[name]
        try:
            items = yaml.safe_load(text if isinstance(text, str) else text.read_text(encoding="utf-8")) or []
        except yaml.YAMLError as e:
            problems.append(f"{rel} can't be read: {e}")
            continue
        if isinstance(items, dict):
            items = items.get("questions") or []
        if not isinstance(items, list):
            problems.append(f"{rel} should be a list of questions.")
            continue
        yield stem, rel, items


def load_tests(cfg: Config, texts: dict[str, str] | None = None) -> list[dict]:
    """The test cards of every module: the items `- test: Every Pallet is a Shipping unit` in the questions
    files, as [{text, module, file}]. The engine checks them (editor/testcards.js). `texts`: the questions
    files by name, as at a Git revision (project.files_at_revision)."""
    out = []
    for module, rel, items in _question_files(cfg, [], texts):
        for item in items:
            if isinstance(item, dict) and isinstance(item.get("test"), str) and item["test"].strip():
                out.append({"text": item["test"].strip(), "module": module, "file": rel})
    return out


def modules_with_questions(cfg: Config) -> set[str]:
    """The modules that have a question or a test card: without an aim of their own, they are ontologies."""
    return {q.module for q in load_questions(cfg)[0]} | {t["module"] for t in load_tests(cfg)}


def load_questions(cfg: Config) -> tuple[list[Question], list[str]]:
    """The competency questions of every module, and the problems with the files (test cards aside)."""
    questions: list[Question] = []
    problems: list[str] = []
    for module, rel, items in _question_files(cfg, problems):
        for i, item in enumerate(items, 1):
            if isinstance(item, str):
                item = {"question": item}
            if isinstance(item, dict) and "test" in item:
                if not isinstance(item["test"], str) or not item["test"].strip() or set(item) - {"test"}:
                    problems.append(f"{rel}, item {i}: a test card is one sentence, `- test: Every X is a Y`.")
                continue
            if not isinstance(item, dict) or not str(item.get("question", "")).strip():
                problems.append(f"{rel}, question {i}: needs 'question'.")
                continue
            expect = item.get("expect", "some")
            if not (expect in ("some", "none") or isinstance(expect, list)):
                problems.append(f"{rel}, question {i}: 'expect' is some, none, or a list of identifiers.")
                continue
            data = item.get("data") or []
            data = [data] if isinstance(data, str) else [str(d) for d in data]
            missing = [d for d in data if not (cfg.root / d).is_file()]
            if missing:
                problems.append(f"{rel}, question {i}: the example data {', '.join(missing)} doesn't exist.")
                continue
            phrasings = item.get("phrasings") or []
            if isinstance(phrasings, str):
                phrasings = [phrasings]
            if not isinstance(phrasings, list) or not all(isinstance(x, str) and x.strip() for x in phrasings):
                problems.append(f"{rel}, question {i}: 'phrasings' is a list of other ways to ask it.")
                continue
            onboarding = item.get("onboarding", False)
            if not isinstance(onboarding, bool):
                problems.append(f"{rel}, question {i}: 'onboarding' is true or false.")
                continue
            text = str(item["question"]).strip()
            phrasings = list(dict.fromkeys(x.strip() for x in phrasings if x.strip().lower() != text.lower()))
            questions.append(Question(module, rel, text, str(item.get("query") or "").strip(), expect, data,
                                      phrasings, onboarding))
    return questions, problems


def repeated_wordings(questions: list[Question]) -> list[str]:
    """Wordings (a question or one of its phrasings) that two questions of a module share: an assistant
    that reads them can't tell which question is meant."""
    seen: dict[tuple[str, str], str] = {}
    out = []
    for q in questions:
        for text in [q.question, *q.phrasings]:
            key = (q.module, " ".join(text.lower().split()))
            if key in seen and seen[key] != q.question:
                out.append(f"{q.file}: \"{text}\" is a wording of both \"{seen[key]}\" and \"{q.question}\". "
                           "Keep it for one of them.")
            seen.setdefault(key, q.question)
    return out


def example_files(cfg: Config) -> set[Path]:
    """The example data files the competency questions use (resolved paths). They are Turtle files in the
    project, but not part of the vocabulary: the project leaves them out, and fmt formats them."""
    if not (cfg.root / QUESTIONS_DIR).is_dir():
        return set()
    return {(cfg.root / d).resolve() for q in load_questions(cfg)[0] for d in q.data}


def questions_path(cfg: Config, module_id: str) -> Path:
    return cfg.root / QUESTIONS_DIR / f"{module_id}.yaml"
