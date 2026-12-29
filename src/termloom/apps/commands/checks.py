"""Commands that check the vocabulary, format its files, and say what a change does."""

from __future__ import annotations

import sys
from pathlib import Path

from . import config_of
from .reviews import event_author, route_of

PARTS = {"rules": "the rules for terms, classes and articles", "format": "are the files written the way termloom writes them",
         "tidy": "does every term have a file of its own", "reasoner": "a full OWL reasoner"}


def options_check(sub) -> None:
    s = sub.add_parser("check", help="find mistakes, say in plain words how to repair them, and repair what can be repaired",
                       description="Checks the rules and whether the files are formatted. --full also runs a full OWL reasoner (HermiT or ELK, "
                                   "through ROBOT), which finds classes that can never have members, and contradictions. --only tidy looks whether "
                                   "every term has its own file, <module>/<id>.ttl; with --fix it moves them there, and only statements move. That is "
                                   "optional: files with several terms work as well.")
    s.add_argument("--fix", action="store_true", help="first repair what termloom can repair: it formats the files; with --only tidy it gives every "
                   "term its own file")
    s.add_argument("--full", action="store_true", help="also run the reasoner")
    s.add_argument("--only", action="append", choices=list(PARTS), metavar="PART",
                   help="only this part (repeatable): " + "; ".join(f"{k}, {v}" for k, v in PARTS.items()))
    s.add_argument("--dry-run", action="store_true", help="with --fix: only show what would change")
    s.add_argument("--strict", action="store_true", help="fail on warnings too")
    s.add_argument("--data", nargs="+", metavar="FILE", help="check these data files against the SHACL rules (the "
                   "classes' checks on data) instead of checking the ontology")
    s.add_argument("--module", action="append", help="with --only tidy: only the terms of this module (repeatable)")
    s.add_argument("--reasoner", choices=["hermit", "elk"],
                   help="hermit handles all of OWL; elk is much faster on very large ontologies but ignores some "
                        "rules (default: reasoner in ontology.yaml, else hermit)")
    s.add_argument("--robot", help="for the reasoner: robot.jar, or the robot script (default: the ROBOT_JAR environment variable, "
                                   "else robot on the PATH)")
    s.add_argument("--timeout", type=int, default=600, help="seconds the reasoner may take")
    s.add_argument("--format", default="text", choices=["text", "github", "markdown", "json"],
                   help="text for people, github for annotations in workflows, markdown for comments, json for tools")
    s.set_defaults(func=cmd_check)


def cmd_check(args) -> int:
    from ...files.project import load_project
    from ...services.validate import ERROR, WARNING, format_issues, validate

    cfg = config_of(args)
    parts = set(args.only or ("rules", "format")) | ({"reasoner"} if args.full else set())
    for wrong, why in ((args.dry_run and not args.fix, "--dry-run goes with --fix: without it, check changes nothing."),
                       (args.module and "tidy" not in parts, "--module goes with --only tidy: the other checks need the whole vocabulary."),
                       (args.data and (args.fix or args.only or args.full), "--data checks data files, so it goes without --fix, --full and --only.")):
        if wrong:
            print(why, file=sys.stderr)
            return 2
    if args.data:
        return _check_data(cfg, args)
    out = sys.stderr if args.format != "text" else sys.stdout  # what --fix did, apart from the answer
    if args.fix:
        if "tidy" in parts and _tidy(cfg, args, out):
            return 1
        if "format" in parts:
            _format(cfg, args.dry_run, out)
        if args.dry_run:
            print("Nothing was changed (--dry-run).", file=out)
            return 0
        cfg = config_of(args)
    issues = []
    if "format" in parts:
        issues += _unformatted(cfg, "rules" not in parts)
    if "tidy" in parts:
        issues += _untidy(cfg, args.module)
    if "rules" in parts:
        issues = validate(load_project(cfg)) + issues
    note = ""
    if "reasoner" in parts:
        from ...services.reason import ReasonError

        try:
            found, note = _reasoner(cfg, args)
        except ReasonError as e:
            print(f"Error: {e}", file=sys.stderr)
            return 2
        issues += found
    if issues or parts != {"reasoner"} or args.format == "json":
        print(format_issues(issues, args.format))
    if note and args.format != "json":
        print(note)
    if any(i.severity == ERROR for i in issues):
        return 1
    if args.strict and any(i.severity == WARNING for i in issues):
        return 1
    return 0


def _check_data(cfg, args) -> int:
    from ...files.project import load_project
    from ...services.validate import ERROR, WARNING, check_data, format_issues

    missing = [f for f in args.data if not Path(f).is_file()]
    if missing:
        print(f"Error: there is no file {missing[0]}.", file=sys.stderr)
        return 1
    issues = check_data(load_project(cfg), [Path(f) for f in args.data])
    if not issues:
        n = len(args.data)
        print(f"The data meets the checks: {n} file{'s' if n != 1 else ''}.")
        return 0
    print(format_issues(issues, args.format))
    wrong = {ERROR, WARNING} if args.strict else {ERROR}
    return 1 if any(i.severity in wrong for i in issues) else 0


def _format(cfg, dry_run: bool, out) -> None:
    from ...files.fmt import format_files

    for r in format_files(cfg, check=dry_run):
        if r.changed:
            print(f"{'Would format' if dry_run else 'Formatted'} {cfg.rel(r.path)}", file=out)


def _unformatted(cfg, unread: bool) -> list:
    """The files that aren't formatted; with `unread` also those that can't be read, which the rules find otherwise."""
    from ...files.fmt import format_files
    from ...services.validate import ERROR, Issue

    results = format_files(cfg, check=True)
    return ([Issue(ERROR, "syntax", r.error, file=cfg.rel(r.path)) for r in results if r.error and unread]
            + [Issue(ERROR, "format", "The file isn't written the way termloom writes it. Repair it with 'termloom check --fix'.", file=cfg.rel(r.path))
               for r in results if r.changed])


def _untidy(cfg, modules) -> list:
    from ...changes.tidy import plan
    from ...services.validate import ERROR, Issue

    p = plan(cfg, modules)
    if p.problems:
        return [Issue(ERROR, "tidy", line) for line in p.problems]
    how = "Repair it with 'termloom check --only tidy --fix'."
    return ([Issue(ERROR, "tidy", f"Its place is {cfg.rel(m.target)}. {how}", file=cfg.rel(m.source)) for m in p.moves]
            + [Issue(ERROR, "tidy", f"It holds what belongs in other files. {how}", file=cfg.rel(path)) for path in p.deleted]
            + [Issue(ERROR, "tidy", f"It isn't in termloom's standard structure. {how}", file=cfg.rel(path)) for path in p.changed])


def _reasoner(cfg, args) -> tuple[list, str]:
    """What the reasoner finds, and a sentence when that is nothing."""
    from ...files.project import load_project
    from ...services.reason import REASONERS, reason
    from ...services.validate import ERROR, WARNING, Issue

    which = args.reasoner or cfg.reasoner or "hermit"
    findings = reason(load_project(cfg), which, args.robot or "", args.timeout)
    issues = [Issue(WARNING if f.kind == "outside" else ERROR, "reasoner", f.message, f.focus, f.file) for f in findings]
    if any(f.kind != "outside" for f in findings):
        return issues, ""
    note = (f"{REASONERS[which]} found no problems{' in this project' if findings else ''}: every class can have members, "
            "and nothing contradicts.")
    if cfg.external:
        titles = ", ".join(e.title for e in cfg.external)
        note += (f"\nAlso read, from the ontologies used read-only ({titles}): broader classes, domains, ranges and what never "
                 "overlaps. Not their other rules.")
    return issues, note


def options_explain(sub) -> None:
    s = sub.add_parser("explain", help="say what a word of the forms (domain, broader term) or a rule of check means, "
                                       "and where the documentation explains it in full")
    s.add_argument("word", nargs="*", help="the word, its formal name (rdfs:domain) or the rule (restates-definition); without it, "
                                           "the list of words")
    s.set_defaults(func=cmd_explain)


def cmd_explain(args) -> int:
    from textwrap import fill

    from ...services.validate import RULES
    from ...services.words import explain, words

    asked = " ".join(args.word)
    if not asked:
        print("The words of the forms:\n")
        for w in words().values():
            print(f"  {w.name:<28} {', '.join(w.formal)}")
        print(f"\n`termloom explain domain` says what one means. It also explains the {len(RULES)} rules of `termloom check`, by "
              "their name.")
        return 0
    found, near = explain(asked)
    if not found:
        print(f"There is no word or rule {asked!r}." + (f" Did you mean: {', '.join(near)}?" if near else "")
              + " `termloom explain` lists the words.", file=sys.stderr)
        return 1
    for i, x in enumerate(found):
        head = f"{x.name} ({', '.join(x.formal) or x.severity})"
        print(("\n" if i else "") + head + "\n\n" + fill(x.text, 88))
        if x.fix:
            print("\n" + fill(f"To repair it: {x.fix}", 88))
        print(f"\nRead more: {x.page}")
    return 0


def _tidy(cfg, args, out) -> bool:
    """Give every term its own file, and say what moved. Returns whether something is in the way."""
    from ...changes.tidy import apply, plan

    def print(line: str) -> None:
        out.write(line + "\n")

    p = plan(cfg, args.module)

    def rel(path):
        return path.relative_to(cfg.root).as_posix()

    if p.problems:
        print("Nothing was changed, because:")
        for line in p.problems:
            print(f"  - {line}")
        return True
    preview = args.dry_run
    if p.empty:
        print("The files are already in termloom's standard structure.")
    for m in p.moves:
        print(f"{'Would move' if preview else 'Moved'} {rel(m.source)} -> {rel(m.target)}")
    for path in p.added:
        print(f"{'Would add' if preview else 'Added'} {rel(path)}")
    for path in p.changed:
        print(f"{'Would change' if preview else 'Changed'} {rel(path)}")
    for path in p.deleted:
        print(f"{'Would remove' if preview else 'Removed'} {rel(path)} (its statements moved to other files)")
    for line in p.converted:
        print(f"{'Would store' if preview else 'Stored'} {line.split(': ', 1)[1]} ({line.split(': ', 1)[0]})")
    if p.skipped:
        print("Sources without a file:")
        for line in p.skipped:
            print(f"  {line}")
    if p.lost:
        print(f"{'Would not take' if preview else 'Not taken'} over from the sources:")
        for line in p.lost:
            print(f"  {line}")
    if p.left:
        print("Left where they are:")
        for path, items in sorted(p.left.items()):
            for item in items:
                print(f"  {rel(path)}: {item}")
    if not p.empty and not args.dry_run:
        apply(cfg, p)
        print("Next: commit the changes and open a pull request.")
    return False


def options_guide(sub) -> None:
    s = sub.add_parser("guide", help="what is in each module, in five steps from purpose to data, and what to do next")
    s.add_argument("module", nargs="?", help="only this module (its id)")
    s.add_argument("--all", action="store_true", help="every task, not only the first three, and every question")
    s.add_argument("--ai", action="store_true",
                   help="how ready the vocabulary is for data and AI: a checklist per term, class and property (definition, names without "
                        "abbreviations, unique other names, datatypes, owner, approved, AI text checked), with the rubric in ontology.yaml "
                        "(readiness.ai)")
    s.add_argument("--minimum", type=float, help="with --ai: the lowest score (percent) to accept; below it the exit "
                                                 "code is 1 (default: readiness.ai.minimum, if set)")
    s.add_argument("--format", default="text", choices=["text", "markdown", "json"],
                   help="text for people, markdown (with --ai) for a workflow's summary, json for tools")
    s.set_defaults(func=cmd_guide)


def cmd_guide(args) -> int:
    import json
    import textwrap

    from ...files.config import AIMS
    from ...files.project import load_project
    from ...model.pipeline import guide, run_questions

    cfg = config_of(args)
    if args.module and args.module not in {m.id for m in cfg.modules}:
        print(f"Error: there is no module '{args.module}'.", file=sys.stderr)
        return 1
    if args.ai:
        return _ai_readiness(cfg, load_project(cfg), args)
    if args.minimum is not None or args.format == "markdown":
        print("--minimum and --format markdown go with --ai.", file=sys.stderr)
        return 2
    project = load_project(cfg)
    if not cfg.modules and args.format != "json":
        print("This project has no modules yet. A module is a part of the vocabulary with its own subject, such as shipping.\n\n"
              "  What to do next\n  1. Add the first module\n"
              "       termloom edit                                       in the browser\n"
              "       termloom add module shipping --title \"Shipping\"     or with a command")
        return 0
    questions = run_questions(project)
    found = {k: g for k, g in guide(project, questions).items() if not args.module or k == args.module}
    if args.format == "json":
        print(json.dumps({k: {**g, "questions": [q.to_dict() for q in questions.get(k, [])]} for k, g in found.items()},
                         indent=2, ensure_ascii=False))
        return 0
    titles = {m.id: m.title for m in cfg.modules}
    marks = {"ready": "✓", "begun": "◐", "none": "○"}
    answers = {"pass": "✓", "fail": "✗", "error": "!", "open": "–"}
    for mid, g in found.items():
        head = f"{titles[mid]}: {AIMS[g['aim']].lower()}"
        print(head)
        print("-" * len(head))
        for i, s in enumerate(g["steps"], 1):
            print(f"  {marks[s['state']]} {i}. {s['title']:18} {s['words']:12} {s['detail']}")
        if g["terms"]:
            print(f"  {g['approved']} of {g['terms']} terms approved")
        tasks = g["tasks"] if args.all else [t for t in g["tasks"] if t["now"]]
        print("\n  What to do next" if tasks else "\n  Nothing to suggest now.")
        for i, t in enumerate(tasks, 1):
            print(f"  {i}. {t['title']}")
            print(textwrap.fill(t["why"], 100, initial_indent="     ", subsequent_indent="     "))
            for name in t["names"]:
                print(f"       {name}")
            if len(t["items"]) > len(t["names"]):
                print(f"       and {len(t['items']) - len(t['names'])} more")
        asked = questions.get(mid, []) if args.module or args.all else []
        if asked:
            print("  The questions")
            for q in asked:
                print(f"    {answers[q.status]} {q.question}" + (" (start here)" if q.onboarding else "")
                      + ("" if q.status == "pass" else f" ({q.detail})"))
                if q.phrasings:
                    print("        also asked as: " + " · ".join(q.phrasings))
        if g["answered"]:
            print(f"  Answered with no, in guide/{mid}.json:")
            for x in g["answered"]:
                print(f"       {x['words']}" + (f" ({x['why']})" if x["why"] else ""))
        if len(g["tasks"]) > len(tasks):
            print(f"  {len(g['tasks']) - len(tasks)} more with --all.")
        if g["note"]:
            print("\n" + textwrap.fill(g["note"], 100, initial_indent="  ", subsequent_indent="  "))
        print()
    return 0


def _ai_readiness(cfg, project, args) -> int:
    """termloom guide --ai: the checklist for data and AI. Exit code 1 below the minimum."""
    import json

    from ...model.pipeline import ai_readiness, render_ai_readiness

    ready: dict = ai_readiness(project)
    if args.module:
        ready = {**ready, "modules": {args.module: ready["modules"][args.module]}}
        m = ready["modules"][args.module]
        ready.update(score=m["score"], ready=m["ready"], total=m["total"])
    low = args.minimum if args.minimum is not None else ready.get("minimum")
    below = low is not None and (ready["score"] or 0) * 100 < low
    if args.format == "json":
        keys = {k for k, m in ready["assessed"].items() if not args.module or m == args.module}
        print(json.dumps({**{k: v for k, v in ready.items() if k not in ("entities", "assessed", "branches")},
                          "minimum": low, "met": None if low is None else not below,
                          "entities": {k: ready["entities"].get(k, []) for k in sorted(keys)},
                          "branches": {k: n for k, n in ready["branches"].items() if k in keys}},
                         indent=1, ensure_ascii=False))
    else:
        titles = {m.id: m.title for m in cfg.modules}
        print(render_ai_readiness(ready, titles, args.format, low), end="")
    return 1 if below else 0


def options_diff(sub) -> None:
    s = sub.add_parser("diff", help="summarise changes against a Git revision, what they do (test cards, consequences) "
                       "and who reviews them")
    s.add_argument("--base", required=True, help="the revision to compare with, e.g. origin/main")
    s.add_argument("--head", help="Git revision (default: working tree)")
    s.set_defaults(func=cmd_diff)


def cmd_diff(args) -> int:
    from ...changes.diff import compute_changes, proposal_effects, render_effects, render_markdown
    from ...changes.routing import render_route
    from ...files.project import changed_paths, config_at_revision, files_at_revision, load_project, load_project_at_revision
    from ...files.questions import QUESTIONS_DIR, load_tests

    cfg = config_of(args)
    try:
        base = load_project_at_revision(config_at_revision(cfg, args.base), args.base)
        head = load_project_at_revision(cfg, args.head) if args.head else load_project(cfg)
    except RuntimeError as exc:
        if "not a git repository" in str(exc):
            print("Error: this project isn't in a Git repository yet. Run 'git init' and commit first.", file=sys.stderr)
        else:
            print(f"Error: can't compare with Git: {exc}", file=sys.stderr)
        return 2
    changes = compute_changes(base, head)
    paths = changed_paths(cfg, args.base, args.head)
    print(render_markdown(changes, paths))
    # What the change does beyond its statements: test cards whose outcome changes, and the consequences.
    tests_before = load_tests(cfg, files_at_revision(cfg, args.base, QUESTIONS_DIR))
    tests_after = load_tests(cfg, files_at_revision(cfg, args.head, QUESTIONS_DIR)) if args.head else load_tests(cfg)
    from ...changes import outside

    others = outside.compare(base, head)
    if others:
        print("\n" + outside.render(others, markdown=True))
    effects = render_effects(proposal_effects(base, head, changes, tests_before, tests_after), any(c["touched"] for c in others))
    if effects:
        print(effects)
    if not args.head:  # the articles as they are in the working tree, as head is
        from ...model.articles import pr_section

        # A pull request that the workflow made of an expert's answer says itself who answered.
        author = "" if event_author() == "github-actions[bot]" else event_author()
        if articles := pr_section(head, changes, paths, args.base, author):
            print(articles)
    print(render_route(base.config, route_of(cfg, base, head, changes, args.base, args.head), event_author()))
    return 0
