"""Commands that check the vocabulary, format its files, and say what a change does."""

from __future__ import annotations

import sys
from pathlib import Path

from ...files.config import STAGES
from . import config_of
from .reviews import event_author, route_of


def options_validate(sub) -> None:
    s = sub.add_parser("validate", aliases=["check"], help="check the ontology and report problems in plain language")
    s.add_argument("--format", default="text", choices=["text", "github", "markdown", "json"],
                   help="text for people, github for annotations in workflows, markdown for comments, json for tools")
    s.add_argument("--strict", action="store_true", help="fail on warnings too")
    s.add_argument("--data", nargs="+", metavar="FILE", help="check these data files against the SHACL rules (the "
                   "classes' checks on data) instead of checking the ontology")
    s.set_defaults(func=cmd_validate)


def cmd_validate(args) -> int:
    from ...files.project import load_project
    from ...services.validate import ERROR, WARNING, format_issues, validate

    cfg = config_of(args)
    if args.data:
        from ...services.validate import check_data

        missing = [f for f in args.data if not Path(f).is_file()]
        if missing:
            print(f"Error: there is no file {missing[0]}.", file=sys.stderr)
            return 1
        issues = check_data(load_project(cfg), [Path(f) for f in args.data])
        if not issues:
            n = len(args.data)
            print(f"The data meets the checks: {n} file{'s' if n != 1 else ''}.")
            return 0
    else:
        issues = validate(load_project(cfg))
    print(format_issues(issues, args.format))
    if any(i.severity == ERROR for i in issues):
        return 1
    if args.strict and any(i.severity == WARNING for i in issues):
        return 1
    return 0


def options_explain(sub) -> None:
    s = sub.add_parser("explain", help="say what a word of the forms (domain, broader term) or a rule of validate means, "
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
        print(f"\n`termloom explain domain` says what one means. It also explains the {len(RULES)} rules of `termloom validate`, by "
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


def options_fmt(sub) -> None:
    s = sub.add_parser("fmt", help="format Turtle files canonically")
    s.add_argument("paths", nargs="*", help="files to format (default: all of the project's .ttl files)")
    s.add_argument("--check", action="store_true", help="only report files that need formatting")
    s.set_defaults(func=cmd_fmt)


def cmd_fmt(args) -> int:
    from ...files.fmt import format_files

    cfg = config_of(args)
    paths = [Path(p).resolve() for p in args.paths] if args.paths else None
    results = format_files(cfg, paths, check=args.check)
    failed = [r for r in results if r.error]
    changed = [r for r in results if r.changed]
    for r in failed:
        print(f"ERROR    {r.path.relative_to(cfg.root)}: {r.error}")
    for r in changed:
        verb = "needs formatting" if args.check else "formatted"
        print(f"{verb:16} {r.path.relative_to(cfg.root)}")
    if args.check and changed:
        print(f"\n{len(changed)} file(s) are not formatted. Run 'termloom fmt' to fix.")
    elif not changed and not failed:
        print(f"All {len(results)} Turtle files are formatted.")
    return 1 if failed or (args.check and changed) else 0


def options_tidy(sub) -> None:
    s = sub.add_parser("tidy", help="put the vocabulary files in termloom's standard structure: one file per term",
                       description="Moves every term into its own file, <module>/<id>.ttl (following the module's "
                                   "layout), and every module's scheme into <module>/_scheme.ttl. Files keep their "
                                   "history where possible (git mv). Only statements move; their content doesn't "
                                   "change, except that narrower links are stored as broader links. Anything that "
                                   "isn't a term or a module stays where it is. Optional: files with several terms "
                                   "work as well.")
    s.add_argument("--module", action="append", help="only the terms of this module")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.add_argument("--check", action="store_true", help="like --dry-run, but fail if anything would change; for CI")
    s.set_defaults(func=cmd_tidy)


def cmd_tidy(args) -> int:
    from ...changes.tidy import apply, plan

    cfg = config_of(args)
    p = plan(cfg, args.module)

    def rel(path):
        return path.relative_to(cfg.root).as_posix()

    if p.problems:
        print("Nothing was changed, because:")
        for line in p.problems:
            print(f"  - {line}")
        return 1
    preview = args.dry_run or args.check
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
    if p.left:
        print("Left where they are:")
        for path, items in sorted(p.left.items()):
            for item in items:
                print(f"  {rel(path)}: {item}")
    if args.check:
        if not p.empty:
            print("Run 'termloom tidy' to put the files in termloom's standard structure.")
        return 0 if p.empty else 1
    if not p.empty and not args.dry_run:
        apply(cfg, p)
        print("Next: termloom validate, then commit the changes and open a pull request.")
    return 0


def options_guide(sub) -> None:
    s = sub.add_parser("guide", help="what is in each module, in five steps from purpose to data, and what to do next")
    s.add_argument("module", nargs="?", help="only this module (its id)")
    s.add_argument("--all", action="store_true", help="every task, not only the first three")
    s.add_argument("--format", default="text", choices=["text", "json"], help="text for people, json for tools")
    s.set_defaults(func=cmd_guide)


def cmd_guide(args) -> int:
    import json
    import textwrap

    from ...files.project import load_project
    from ...model.pipeline import guide

    cfg = config_of(args)
    if args.module and args.module not in {m.id for m in cfg.modules}:
        print(f"Error: there is no module '{args.module}'.", file=sys.stderr)
        return 1
    found = {k: g for k, g in guide(load_project(cfg)).items() if not args.module or k == args.module}
    if args.format == "json":
        print(json.dumps(found, indent=2, ensure_ascii=False))
        return 0
    titles = {m.id: m.title for m in cfg.modules}
    marks = {"ready": "✓", "begun": "◐", "none": "○"}
    for mid, g in found.items():
        print(titles[mid])
        print("-" * len(titles[mid]))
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


def options_readiness(sub) -> None:
    s = sub.add_parser("readiness", help="what each module still needs for its next stage (vocabulary, taxonomy, ..., "
                       "ontology), and its competency questions")
    s.add_argument("module", nargs="?", help="only this module (its id)")
    s.add_argument("--ai", action="store_true",
                   help="readiness for data and AI: a checklist per term, class and property (definition, names "
                        "without abbreviations, unique other names, datatypes, owner, approved, AI text checked), "
                        "with the rubric in ontology.yaml (readiness.ai)")
    s.add_argument("--minimum", type=float, help="--ai: the lowest score (percent) to accept; below it the exit "
                                                 "code is 1 (default: readiness.ai.minimum, if set)")
    s.add_argument("--format", default="text", choices=["text", "markdown", "json"],
                   help="text for people, markdown (--ai) for a workflow's summary, json for tools")
    s.set_defaults(func=cmd_readiness)


def _ai_readiness(cfg, project, args) -> int:
    """termloom readiness --ai: the checklist for data and AI. Exit code 1 below the minimum."""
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


def cmd_readiness(args) -> int:
    import json

    from ...files.project import load_project
    from ...model.pipeline import readiness, run_questions

    cfg = config_of(args)
    if args.module and args.module not in {m.id for m in cfg.modules}:
        print(f"Error: there is no module '{args.module}'.", file=sys.stderr)
        return 1
    project = load_project(cfg)
    if args.ai:
        return _ai_readiness(cfg, project, args)
    if args.format == "markdown" or args.minimum is not None:
        print("Error: --format markdown and --minimum go with --ai.", file=sys.stderr)
        return 2
    questions = run_questions(project)
    result = {k: v for k, v in readiness(project, questions=questions).items() if not args.module or k == args.module}
    if args.format == "json":
        print(json.dumps({k: {**r.to_dict(), "questions": [q.to_dict() for q in questions.get(k, [])]}
                          for k, r in result.items()}, indent=2, ensure_ascii=False))
        return 0
    marks = {"pass": "✓", "fail": "✗", "error": "!", "open": "–"}
    for mid, r in result.items():
        m = r.module
        head = f"{m.title}: {m.stage_label}" + (f", next {STAGES[r.next].lower()}" if r.next else " (the last stage)")
        print(head)
        print("-" * len(head))
        if r.ahead_text:
            print(f"  {r.ahead_text} Then change its stage in ontology.yaml.")
        for stage, when, checks in r.groups():
            print(f"  {STAGES[stage]}" + {"now": " (this stage)", "next": " (next stage)", "earlier": " (still open)"}[when])
            for c in checks:
                mark = "✓" if c.ok else "·" if c.advice else "✗"
                print(f"    {mark} {c.text}{f' ({c.detail})' if c.detail else ''}{' (advice)' if c.advice and not c.ok else ''}")
                for item in [] if c.ok else c.items:
                    print(f"        {item}")
        qs = questions.get(mid, [])
        if qs:
            print("  Competency questions")
            for q in qs:
                print(f"    {marks[q.status]} {q.question}" + (" (start here)" if q.onboarding else "")
                      + ("" if q.status == "pass" else f" ({q.detail})"))
                if q.phrasings:
                    print("        also asked as: " + " · ".join(q.phrasings))
        if r.next:
            print(f"  {'Ready' if r.ready else 'Not yet ready'} for the {STAGES[r.next].lower()} stage."
                  + (" Change the module's stage in ontology.yaml." if r.ready else ""))
        print()
    return 0


def options_reason(sub) -> None:
    s = sub.add_parser("reason", help="run a full OWL reasoner (HermiT or ELK, through ROBOT) and explain in "
                                      "sentences which classes can never have members, and contradictions")
    s.add_argument("--reasoner", choices=["hermit", "elk"],
                   help="hermit handles all of OWL; elk is much faster on very large ontologies but ignores some "
                        "rules (default: reasoner in ontology.yaml, else hermit)")
    s.add_argument("--robot", help="robot.jar, or the robot script (default: the ROBOT_JAR environment variable, "
                                   "else robot on the PATH)")
    s.add_argument("--timeout", type=int, default=600, help="seconds the reasoner may take (default 600)")
    s.add_argument("--format", default="text", choices=["text", "github", "markdown", "json"],
                   help="as for validate")
    s.set_defaults(func=cmd_reason)


def cmd_reason(args) -> int:
    from ...files.project import load_project
    from ...services.reason import REASONERS, ReasonError, reason
    from ...services.validate import ERROR, WARNING, Issue, format_issues

    cfg = config_of(args)
    which = args.reasoner or cfg.reasoner or "hermit"
    try:
        findings = reason(load_project(cfg), which, args.robot or "", args.timeout)
    except ReasonError as e:
        print(f"Error: {e}", file=sys.stderr)
        return 2
    own = [f for f in findings if f.kind != "outside"]
    if findings:
        issues = [Issue(WARNING if f.kind == "outside" else ERROR, "reasoner", f.message, f.focus, f.file) for f in findings]
        print(format_issues(issues, args.format))
    if own:
        return 1
    print(f"{REASONERS[which]} found no problems{' in this project' if findings else ''}: every class can have members, "
          "and nothing contradicts.")
    if cfg.external:
        titles = ", ".join(e.title for e in cfg.external)
        print(f"Also read, from the ontologies used read-only ({titles}): broader classes, domains, ranges and what never "
              "overlaps. Not their other rules.")
    return 0


def options_diff(sub) -> None:
    s = sub.add_parser("diff", help="summarise changes against a Git revision, what they do (test cards, consequences) "
                       "and who reviews them")
    s.add_argument("--base", required=True, help="the revision to compare with, e.g. origin/main")
    s.add_argument("--head", help="Git revision (default: working tree)")
    s.set_defaults(func=cmd_diff)


def cmd_diff(args) -> int:
    from ...changes.diff import compute_changes, proposal_effects, render_effects, render_markdown
    from ...changes.routing import render_route
    from ...files.project import config_at_revision, files_at_revision, load_project, load_project_at_revision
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
    print(render_markdown(changes))
    # What the change does beyond its statements: test cards whose outcome changes, and the consequences.
    tests_before = load_tests(cfg, files_at_revision(cfg, args.base, QUESTIONS_DIR))
    tests_after = load_tests(cfg, files_at_revision(cfg, args.head, QUESTIONS_DIR)) if args.head else load_tests(cfg)
    effects = render_effects(proposal_effects(base, head, changes, tests_before, tests_after))
    if effects:
        print(effects)
    if not args.head:  # the articles as they are in the working tree, as head is
        from ...files.project import changed_paths
        from ...model.articles import pr_section

        if articles := pr_section(head, changes, changed_paths(cfg, args.base)):
            print(articles)
    print(render_route(base.config, route_of(cfg, base, head, changes, args.base, args.head), event_author()))
    return 0
