"""Command-line interface: ``termloom <command>``."""

from __future__ import annotations

import argparse
import functools
import http.server
import os
import sys
import webbrowser
from pathlib import Path

from .. import __version__
from ..files.config import CACHE_DIR, CONFIG_FILE, STAGES, ConfigError, load_config


def _config(args):
    return load_config(Path(args.project) if args.project else None)


def cmd_init(args) -> int:
    from .scaffold import DEFAULT_SPEC, init_project

    target = Path(args.directory).resolve()
    target.mkdir(parents=True, exist_ok=True)
    written = init_project(
        target, title=args.title, base_iri=args.base_iri, prefix=args.prefix, repo=args.repo or "",
        description=args.description or "", tool_spec=args.tool_spec or DEFAULT_SPEC, force=args.force,
        host=args.host,
    )
    print(f"Created {len(written)} files in {target}")
    print("Next: termloom add-module <id> --title \"...\"  then  termloom add --module <id> --label \"...\"")
    print("On GitHub: push the folder, then run 'termloom setup-github' (labels and Pages).")
    return 0


def cmd_add_module(args) -> int:
    from ..changes.authoring import add_module_to_config

    cfg = _config(args)
    module = add_module_to_config(cfg, args.id, args.title or "", args.stage, args.steward or "", args.description or "")
    print(f"Module '{module.id}' ready in {module.path}/")
    return 0


def cmd_add(args) -> int:
    from ..changes.authoring import ConceptSpec, add_concept

    cfg = _config(args)
    spec = ConceptSpec(
        label=args.label, module=args.module, id=args.id or "", definition=args.definition or "",
        broader=args.broader or [], related=args.related or [], synonyms=args.synonym or [],
        status=args.status, examples=args.example or [],
    )
    path = add_concept(cfg, spec, overwrite=args.overwrite)
    print(f"Added {path.relative_to(cfg.root)}")
    return 0


def cmd_add_class(args) -> int:
    from ..model.ontology import add_class

    cfg = _config(args)
    path = add_class(cfg, args.module, args.label or "", id=args.id or "", definition=args.definition or "",
                     subclass_of=args.subclass_of or [], term=args.term or "", status=args.status,
                     rules=args.rule or [], defined_as=args.defined_as or [],
                     keys=args.key or [], divided_into=args.divided_into or [])
    print(f"Added {path.relative_to(cfg.root)}")
    return 0


def cmd_add_property(args) -> int:
    from ..model.ontology import add_property

    cfg = _config(args)
    path = add_property(cfg, args.module, args.label, id=args.id or "", kind=args.kind or "",
                        definition=args.definition or "", domain=args.domain or [], range=args.range or "",
                        subproperty_of=args.subproperty_of or [], inverse_of=args.inverse_of or "",
                        status=args.status, characteristics=args.characteristic or [], same_as=args.same_as or [],
                        disjoint_with=args.disjoint_with or [], chains=args.chain or [])
    print(f"Added {path.relative_to(cfg.root)}")
    return 0


def cmd_add_individual(args) -> int:
    from ..model.ontology import add_individual

    cfg = _config(args)
    values = []
    for v in args.value or []:
        prop, sep, value = v.partition("=")
        if not sep:
            print(f"Error: write a value as property=value, not '{v}'.", file=sys.stderr)
            return 2
        values.append((prop.strip(), value))
    path = add_individual(cfg, args.module, args.label, types=args.type or [], id=args.id or "",
                          definition=args.definition or "", values=values, status=args.status,
                          same_as=args.same_as or [], different_from=args.different_from or [])
    print(f"Added {path.relative_to(cfg.root)}")
    return 0


def cmd_import_csv(args) -> int:
    from ..changes.authoring import import_csv

    cfg = _config(args)
    written = import_csv(cfg, Path(args.file), args.module, overwrite=args.overwrite)
    print(f"Imported {len(written)} terms from {args.file}")
    return 0


def cmd_export_sheet(args) -> int:
    from ..changes.spreadsheet import export, save
    from ..files.project import load_project

    cfg = _config(args)
    modules = args.module or None
    for m in modules or []:
        cfg.module(m)  # an unknown module stops here, with its message
    sheet = export(load_project(cfg), modules)
    out = Path(args.output or f"{modules[0] if modules and len(modules) == 1 else cfg.prefix}.xlsx")
    save(sheet, out, cfg)
    print(f"Wrote {len(sheet.rows)} terms to {out}")
    if out.suffix.lower() != ".csv":
        print("Change cells or add rows, then run: termloom import-sheet " + out.as_posix())
    return 0


def cmd_new_from_pattern(args) -> int:
    import yaml

    from ..changes.spreadsheet import SheetError, read_table
    from ..model import engine
    from ..model.editor_data import settings as editor_settings
    from ..model.editor_data import snapshot
    from ..model.patterns import find_pattern, rows_of

    cfg = _config(args)
    if args.module:
        cfg.module(args.module)
    path = find_pattern(cfg, args.pattern)
    if path is None:
        print(f"There is no pattern '{args.pattern}' in patterns/.", file=sys.stderr)
        return 1
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    except (yaml.YAMLError, UnicodeDecodeError) as exc:
        print(f"Can't read {path}: {exc}", file=sys.stderr)
        return 1
    try:
        table = read_table(Path(args.rows))
    except (SheetError, UnicodeDecodeError) as exc:
        print(f"Can't read {args.rows}: {exc}", file=sys.stderr)
        return 1
    fields = (raw or {}).get("fields") or []
    rows = rows_of(table, [f if isinstance(f, dict) else {"id": str(f)} for f in fields])
    snap = snapshot(cfg)
    plan = engine.module("patterns").call("patternPlan", {
        "settings": editor_settings(cfg, "local"), "files": snap["files"], "raw": raw,
        "path": path.relative_to(cfg.root).as_posix() if path.is_relative_to(cfg.root) else path.name,
        "rows": rows, "module": args.module or ""})
    if plan["problems"]:
        print("The pattern can't be used:", file=sys.stderr)
        for p in plan["problems"]:
            print(f"  - {p}", file=sys.stderr)
        return 1
    bad = [i for i in plan["items"] if i["problems"]]
    for i in plan["items"]:
        mark = "x" if i["problems"] else "+"
        print(f"  {mark} row {i['row'] + 1}: {i['label'] or '(no name)'}" + (f" ({i['id']})" if i["id"] else ""))
        for p in i["problems"]:
            print(f"      - {p}")
        for n in i["notes"][:1] if not i["problems"] else []:
            print(f"      ~ {n}")
    if not plan["items"]:
        print("The spreadsheet has no rows.", file=sys.stderr)
        return 1
    if bad:
        print(f"Nothing was created: {len(bad)} of {len(plan['items'])} rows have problems. Fix them and try again.",
              file=sys.stderr)
        return 1
    what = "classes" if plan["pattern"]["creates"] == "class" else "terms"
    if args.dry_run:
        print(f"Would create {len(plan['changes'])} {what} (nothing written: --dry-run).")
        return 0
    for c in plan["changes"]:
        target = cfg.root / c["path"]
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(c["text"], encoding="utf-8")
    print(f"Created {len(plan['changes'])} {what} from the pattern \"{plan['pattern']['title']}\". Run 'termloom "
          "validate', then commit them on a branch and open a pull request.")
    return 0


def cmd_import_sheet(args) -> int:
    from ..changes.spreadsheet import SheetError, apply_import, plan_import, read_table
    from ..files.project import load_project

    cfg = _config(args)
    if args.module:
        cfg.module(args.module)
    try:
        table = read_table(Path(args.file))
    except (SheetError, UnicodeDecodeError) as exc:
        print(f"Can't read {args.file}: {exc}", file=sys.stderr)
        return 1
    plan = plan_import(load_project(cfg), table, args.module)
    for note in plan.notes:
        print(f"Note: {note}")
    if plan.problems:
        print("Nothing was imported. Fix these rows and try again:", file=sys.stderr)
        for p in plan.problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    if not plan.changes:
        print(f"No changes: the sheet's {plan.unchanged} terms are as they are in the files.")
        return 0
    for c in plan.changes:
        print(f"  - {c.sentence}")
    if args.dry_run:
        print(f"Would {plan.message[len('Import a spreadsheet: '):]} (nothing written: --dry-run).")
        return 0
    apply_import(plan)
    print(f"Done: {plan.message[len('Import a spreadsheet: '):]}. Run 'termloom validate', then commit the "
          "changes on a branch and open a pull request, so they are reviewed as one change.")
    return 0


def cmd_external(args) -> int:
    from ..files import external

    cfg = _config(args)
    if args.action == "list":
        if not cfg.external:
            print("No external ontologies. Add one with: termloom external add schema "
                  f"(known: {', '.join(external.PRESETS)})")
        for e in cfg.external:
            print(f"{e.prefix:<10} {e.title}  <{e.namespace}>  {e.file}")
        return 0
    if not args.name:
        print("Name the ontology, for example: termloom external add schema", file=sys.stderr)
        return 2
    if args.action == "remove":
        external.remove(cfg, args.name)
        print(f"Removed {args.name}.")
        return 0
    try:
        entry, n = external.add(cfg, args.name, source=args.source or "", prefix=args.prefix or "",
                                namespace=args.namespace or "", title=args.title or "")
    except external.ExternalError as exc:
        print(exc, file=sys.stderr)
        return 1
    print(f"Added {entry.title} as '{entry.prefix}': {n} classes, properties and terms in {entry.file}.")
    print("The editor now offers them, and the website shows their names. Commit the file and ontology.yaml.")
    return 0


def cmd_data(args) -> int:
    from rdflib import URIRef

    from ..files.project import load_project
    from ..model import data

    cfg = _config(args)
    if args.action == "list":
        if not cfg.data:
            print("No data sources. List them under 'data' in ontology.yaml; see 'Data that uses the vocabulary' "
                  "in the documentation.")
        for source, manifest, problem in data.pinned(cfg):
            if manifest is None:
                state = problem or "not pulled yet: run 'termloom data pull " + source.name + "'"
            else:
                used = data.by_entity(manifest)
                tables = manifest.get("tables") or []
                state = (f"{data.label(manifest)}: {len(tables)} tables, "
                         f"{sum(len(t.get('columns') or []) for t in tables)} columns, {len(used)} entities used")
            print(f"{source.name:<20} {state}")
        return 0
    from ..model.dbt import Vocabulary

    project = load_project(cfg)
    try:
        pulled = data.pull(cfg, args.name or "", lambda iri: project.describe(URIRef(iri)),
                           Vocabulary.of(project, cfg))
    except data.DataError as exc:
        print(exc, file=sys.stderr)
        return 1
    for p in pulled:
        where = cfg.rel(p.path)
        for note in p.notes:
            print(f"{p.source.name}: {note}", file=sys.stderr)
        if p.unchanged:
            print(f"{p.source.name}: {p.new}, unchanged.")
            continue
        moved = f"{p.old} → {p.new}" if p.old is not None and p.old != p.new else p.new
        print(f"{p.source.name}: {moved}, pinned in {where}.")
        for line in p.changes:
            print(f"  {line}")
    if any(not p.unchanged for p in pulled):
        print("Run 'termloom validate' to see whether a change of the vocabulary affects it, and commit the files.")
    return 0


def cmd_fmt(args) -> int:
    from ..files.fmt import format_files

    cfg = _config(args)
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


def cmd_validate(args) -> int:
    from ..files.project import load_project
    from ..services.validate import ERROR, WARNING, format_issues, validate

    cfg = _config(args)
    if args.data:
        from ..services.validate import check_data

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


def cmd_readiness(args) -> int:
    import json

    from ..files.config import STAGES
    from ..files.project import load_project
    from ..model.pipeline import readiness, run_questions

    cfg = _config(args)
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


def _ai_readiness(cfg, project, args) -> int:
    """termloom readiness --ai: the checklist for data and AI. Exit code 1 below the minimum."""
    import json

    from ..model.pipeline import ai_readiness, render_ai_readiness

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


def cmd_diff(args) -> int:
    from ..changes.diff import compute_changes, proposal_effects, render_effects, render_markdown
    from ..changes.routing import render_route
    from ..files.project import config_at_revision, files_at_revision, load_project, load_project_at_revision
    from ..files.questions import QUESTIONS_DIR, load_tests

    cfg = _config(args)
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
        from ..files.project import changed_paths
        from ..model.articles import pr_section

        if articles := pr_section(head, changes, changed_paths(cfg, args.base)):
            print(articles)
    print(render_route(base.config, _route(cfg, base, head, changes, args.base, args.head), _event_author()))
    return 0


def _event_author() -> str:
    """In a workflow for a pull request: who opened it; "" elsewhere."""
    import json
    import os

    try:
        event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
        return event["pull_request"]["user"]["login"]
    except (KeyError, TypeError, OSError, ValueError):
        return ""


def _route(cfg, base, head, changes, base_rev: str, head_rev: str | None):
    from ..changes.routing import route
    from ..files.project import changed_paths, text_at_revision

    return route(base, head, changes, changed_paths(cfg, base_rev, head_rev),
                 text_at_revision(cfg, base_rev, "ontology.yaml"), text_at_revision(cfg, head_rev, "ontology.yaml"))


def cmd_route(args) -> int:
    """Minor or major, and whose approval a major change needs; with --pr, label the pull request, and
    with --check, fail while a steward's approval is missing (the required check 'Steward approval')."""
    import json

    from ..adapters.github_api import GitHubAPI, GitHubError
    from ..changes.diff import compute_changes
    from ..changes.routing import MAJOR, approval, render_route, set_label
    from ..files.project import config_at_revision, load_project, load_project_at_revision

    cfg = _config(args)
    try:
        # Who approves is what the base says: a proposal can't change the rules it is judged by.
        rules = config_at_revision(cfg, args.base)
        base = load_project_at_revision(rules, args.base)
        head = load_project_at_revision(cfg, args.head) if args.head else load_project(cfg)
        r = _route(cfg, base, head, compute_changes(base, head), args.base, args.head)
    except RuntimeError as exc:
        print(f"Error: can't compare with Git: {exc}", file=sys.stderr)
        return 2
    if args.format == "json":
        print(json.dumps(r.to_dict(rules), indent=2, ensure_ascii=False))
    else:
        print(render_route(rules, r, _event_author()).rstrip())
    if not args.pr:
        return 0
    try:
        api = GitHubAPI.from_env(cfg)
        if args.label and r.reasons:
            set_label(api, args.pr, r.level)
        found = approval(rules, r, api, args.pr, args.base) if args.check else None
    except GitHubError as exc:
        print(f"Error: GitHub: {exc}", file=sys.stderr)
        return 2
    if found and found.missing:
        print(f"\nWaiting for the approval of {'; and of '.join(f'{n.what} ({n.names})' for n in found.missing)}: "
              f"this {MAJOR} change changes meaning or structure.", file=sys.stderr)
        for n in found.missing:
            if n.why:
                print(f"{n.why}, and can't approve their own change.", file=sys.stderr)
        if found.outdated:
            print(f"It changed after {', '.join('@' + u for u in sorted(found.outdated))} approved it, so that approval "
                  "doesn't count any more: look at it again.", file=sys.stderr)
        return 1
    if found and found.needed:
        print(f"\nApproved by everyone it needs: {'; '.join(n.what for n in found.needed)}.")
    elif args.check and r.level == MAJOR:
        print("\nNo module it touches has a steward, so nobody in particular has to approve it: the repository's own "
              "rules decide.")
    return 0


def cmd_waiting(args) -> int:
    """Open suggestions and pull requests, longest waiting first; with --escalate, ask who is next."""
    import json
    from datetime import date

    from ..adapters.github_api import GitHubAPI, GitHubError
    from ..services.waiting import escalate, render, waiting

    cfg = _config(args)
    try:
        today = date.fromisoformat(args.today) if args.today else None
    except ValueError:
        print(f"Error: --today must be a date like 2026-12-07, not '{args.today}'.", file=sys.stderr)
        return 2
    try:
        api = GitHubAPI.from_env(cfg)
        items = waiting(cfg, api, today)
        done = escalate(cfg, api, items) if args.escalate else []
    except GitHubError as exc:
        print(f"Error: GitHub: {exc}", file=sys.stderr)
        return 2
    if args.format == "json":
        print(json.dumps({"waitingDays": cfg.review.waiting_days, "items": [w.to_dict() for w in items]}, indent=2))
    else:
        print(render(cfg, items, args.format))
    for line in done:
        print(f"Escalated {line}")
    return 0


def cmd_codeowners(args) -> int:
    """Write .github/CODEOWNERS from the modules' stewards (--check: say whether it is current)."""
    from ..changes.routing import CODEOWNERS, codeowners

    cfg = _config(args)
    path = cfg.root / CODEOWNERS
    want = codeowners(cfg)
    has_stewards = any(m.steward for m in cfg.modules)
    current = path.read_text(encoding="utf-8") if path.is_file() else ""
    if args.check:
        if current == want or (not has_stewards and not current):
            print(f"{CODEOWNERS} is current.")
            return 0
        print(f"{CODEOWNERS} doesn't match the stewards in ontology.yaml: run 'termloom codeowners'.", file=sys.stderr)
        return 1
    if not has_stewards:
        print("No module has a steward (modules[].steward in ontology.yaml): nothing to write.")
        return 0
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(want, encoding="utf-8")
    print(f"Wrote {CODEOWNERS}: " + ", ".join(f"{m.id} \u2192 {m.steward}" for m in cfg.modules if m.steward))
    return 0


def _build(args):
    from ..files.project import load_project
    from ..publishing.site import SiteBuilder

    cfg = _config(args)
    out = Path(args.out).resolve() if args.out else cfg.root / "dist" / "site"
    cache = cfg.root / CACHE_DIR  # what the last build read and made: the next one does only what changed
    project = load_project(cfg, cache=cache / "parsed.json")
    if project.errors:
        for e in project.errors:
            print(f"ERROR    {e.path.relative_to(cfg.root)}: {e.message}", file=sys.stderr)
        print("Fix the files above first (they could not be read).", file=sys.stderr)
        return None
    if args.site_url:
        cfg.site_url = args.site_url
    preview = None
    if getattr(args, "preview_base", None):
        from ..changes.diff import compute_changes
        from ..files.project import load_project_at_revision
        from ..publishing.site import Preview

        try:
            base = load_project_at_revision(cfg, args.preview_base)
        except Exception as exc:  # noqa: BLE001 (unknown revision, not a Git repository, ...)
            print(f"Error: cannot read revision '{args.preview_base}': {exc}", file=sys.stderr)
            return None
        from ..files.config import public_url
        from ..publishing.pages import preview_path

        number = str(args.preview_number or "")
        official = public_url(cfg)
        discussion = f"{cfg.github.url}/pull/{number}" if number and cfg.github.enabled else ""
        now = {cfg.rel(p): t for p, t in project.texts.items()}
        then = {cfg.rel(p): t for p, t in base.texts.items()}
        before = {p: then.get(p) for p in sorted(set(now) | set(then)) if now.get(p) != then.get(p)}
        preview = Preview(number, compute_changes(base, project), official, discussion, before)
        if cfg.articles_mermaid not in ("cdn", "off"):  # a script: the proposal's own doesn't run beside the website
            from ..files.project import text_at_revision

            file = cfg.root / cfg.articles_mermaid
            preview.own_mermaid = file.is_file() and file.read_text(encoding="utf-8") == text_at_revision(
                cfg, args.preview_base, cfg.articles_mermaid)
        from ..files.project import changed_paths, text_at_revision

        try:
            preview.changed = changed_paths(cfg, args.preview_base)
        except Exception:  # noqa: BLE001 (no Git: no list)
            preview.changed = None
        if cfg.articles_path:  # the articles it adds, changes or deletes, listed on changes.html
            preview.articles = [p for p in preview.changed or [] if p.startswith(cfg.articles_path + "/") and p.lower().endswith(".md")]
        if official and number:
            cfg.site_url = f"{official}{preview_path(number)}/"
            # Only the pages it affects, when the rest is on the website: a proposal to change its branch.
            from ..publishing.preview import every_page_because

            if args.full or preview.changed is None or args.preview_base.removeprefix("origin/") != cfg.github.branch:
                pass
            elif why := every_page_because(cfg, preview.changed):
                print(f"The preview has every page, as the proposal changes {why}.")
            else:
                preview.partial = True
                preview.articles_before = {p: text_at_revision(cfg, args.preview_base, p) for p in preview.articles}
    builder = SiteBuilder(project, out, preview=preview, cache=cache)
    n = builder.build(full=getattr(args, "full", False))
    extra = f" and {builder.ontology_pages} ontology pages (classes, properties, individuals)" if builder.ontology_pages else ""
    total = n + builder.ontology_pages
    redone = f" ({builder.rendered} of them made again, the rest unchanged)" if builder.rendered < total else ""
    print(f"Built {n} term pages{extra} in {out}{redone}")
    if builder.left_out:
        print(f"The preview has the {total - builder.left_out} of them the proposal may change; links to the others go to the website.")
    from ..publishing.pages import size_note

    if cfg.github.enabled and (note := size_note(out)):
        print(f"Warning: {note}", file=sys.stderr)
    if not preview and not cfg.github.enabled and not cfg.feedback.enabled:  # said here, not to the site's readers
        print("Note: the term pages have no feedback buttons. Add github.repo (or feedback.endpoint) to "
              f"{CONFIG_FILE} to let readers comment and suggest changes.", file=sys.stderr)
    return out


def cmd_build(args) -> int:
    return 0 if _build(args) else 1


def cmd_serve(args) -> int:
    out = _build(args)
    if not out:
        return 1
    from .editing import Server

    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(out))
    Server.allow_reuse_address = True
    with Server(("127.0.0.1", args.port), handler) as httpd:
        url = f"http://127.0.0.1:{args.port}/index.html"
        print(f"Serving {out} at {url}  (Ctrl+C to stop)")
        if not args.no_browser:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
    return 0


def cmd_provenance(args) -> int:
    from ..model import provenance as prov

    cfg = _config(args)
    if args.action == "check":
        try:
            result = prov.check(cfg, args.base, args.head)
        except RuntimeError as exc:
            print(f"Error: can't compare with Git: {exc}", file=sys.stderr)
            return 2
        if not result.commits:
            print(f"No commit after {args.base} says it brings in AI text ({prov.TRAILER}).")
            return 0
        n, r = len(result.commits), result.recorded
        print(f"{n} commit{'s' * (n != 1)} {'bring' if n != 1 else 'brings'} in AI text; {r} of the texts still "
              f"there {'has' if r == 1 else 'have'} a record{' each' if r > 1 else ''}.")
        if result.missing:
            print(f"\nNo record of where these came from ({prov.PROV_DIR}/):", file=sys.stderr)
            for m in result.missing:
                print(f"  {m.sentence()}", file=sys.stderr)
            print("\nAccept AI text through termloom (an accepted suggestion, the editor, termloom mcp), which "
                  "records it; or, if a person rewrote it, say so by changing the commit's message.", file=sys.stderr)
            return 1
        return 0
    from rdflib import URIRef

    from ..files.project import load_project

    project = load_project(cfg)
    if args.action == "yield":
        import json

        from ..adapters.github_api import GitHubError, login
        from ..model.provenance import AI_LABEL

        issues = None
        api = login(cfg) if cfg.github.enabled and not args.no_github else None
        if api is not None:
            try:
                issues = api.paginate(f"issues?labels={AI_LABEL}&state=all")
            except GitHubError as exc:
                print(f"GitHub: {exc}", file=sys.stderr)
        rows = prov.yield_of(cfg, project.data, issues)
        if args.format == "json":
            print(json.dumps({"github": issues is not None, "kinds": [r.to_dict() for r in rows]}, indent=1))
        else:
            print(prov.render_yield(rows, args.format, github=issues is not None), end="")
        return 0
    if args.action == "prune":
        changed = prov.prune(cfg, project.data)
        for path in changed:
            print(f"pruned {cfg.rel(path)}")
        if not changed:
            print("Every record holds; nothing to prune.")
        return 0
    records = prov.load(cfg)
    held = [r for r in records if r.holds(project.data)]
    for r in held:
        where = f" ({r.lang})" if r.lang else ""
        state = "edited before it was accepted" if r.edited else f"accepted by {r.accepted_by or 'review'}"
        print(f"{project.label(URIRef(r.entity))}: {r.field}{where} by {r.model}, {state}"
              + (f" on {r.date}" if r.date else "") + (f" ({r.source})" if r.source else ""))
    print(f"\n{len(held)} of {len(records)} records hold: their text is still as AI drafted it.")
    return 0


def cmd_mcp(args) -> int:
    from .mcp import serve

    return serve(_config(args), proposals=args.allow_proposals, usage_log=args.usage_log or "",
                 keep_days=args.keep_days)


def cmd_gaps(args) -> int:
    """What AI assistants looked for and didn't find, from the usage log termloom mcp --usage-log keeps."""
    import json

    from .gaps import gaps, render

    if args.days < 1:
        print("Error: --days is at least 1.", file=sys.stderr)
        return 2
    report = gaps(_config(args), args.days)
    print(json.dumps(report, ensure_ascii=False, indent=1) if args.json else render(report))
    return 0


def cmd_vault(args) -> int:
    from ..files.project import load_project
    from ..publishing.vault import CARDS, make_vault

    cfg = _config(args)
    try:
        r = make_vault(cfg, load_project(cfg))
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2
    rel = r.folder.relative_to(cfg.root).as_posix()
    total = r.written + r.unchanged
    print(f"{total} term cards in {rel}/{CARDS}/ ({r.written} written, {r.unchanged} as they were"
          + (f", {len(r.removed)} of terms that are gone removed" if r.removed else "") + ").")
    if r.gitignore:
        print("Added to .gitignore: " + ", ".join(r.gitignore))
    if r.settings:
        print(f"Wrote Obsidian's settings for termloom to {r.settings.relative_to(cfg.root).as_posix()}: wikilinks, new "
              "pictures in assets/ next to the article, properties shown.")
    print(f"Open the folder {rel}/ as a vault in Obsidian. Run termloom vault again after the terms change.")
    return 0


def cmd_edit(args) -> int:
    from .editing import serve

    cfg = _config(args)
    if not cfg.modules:
        print("Error: this project has no modules yet. Add one with 'termloom add-module'.", file=sys.stderr)
        return 2
    try:
        serve(cfg, port=args.port, open_browser=not args.no_browser, term=args.term or "")
    except OSError as exc:
        print(f"Error: could not start the editor on port {args.port}: {exc}. Try --port.", file=sys.stderr)
        return 1
    return 0


def cmd_triage(args) -> int:
    from ..files.project import load_project
    from ..services.triage import apply_triage, triage

    cfg = _config(args)
    body = Path(args.file).read_text(encoding="utf-8")
    project = load_project(cfg)
    result = triage(project, body, title=args.title or "")
    if args.apply:
        from ..adapters.github_api import GitHubAPI, GitHubError
        from ..files.config import public_url
        from ..services.reviews import apply_verdict

        try:
            api = GitHubAPI.from_env(cfg)
            done = apply_verdict(api, project, args.apply, body, public_url(cfg))
            if done is not None:  # a verdict in a review campaign
                print("\n".join(done))
                return 0
            if not result.found:
                print("No known term found; nothing to do.")
                return 0
            from ..services.suggestions import accept_hint

            hint = accept_hint(project, body, args.title or "")
            if hint:
                result.message += "\n\n" + hint
            for line in apply_triage(api, args.apply, result):
                print(line)
        except GitHubError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1
        return 0
    if args.github_output:
        sys.stdout.write(result.github_output())
    else:
        print(result.message if result.found else "No known term found.")
        if result.found:
            print(f"term: {result.concept}\nmodule: {result.module}\nsteward: {result.steward}")
    return 0


def cmd_review(args) -> int:
    from ..files.project import load_project
    from ..model.campaigns import load_campaigns
    from ..services.reviews import sync_campaign

    cfg = _config(args)
    project = load_project(cfg)
    campaigns, problems = load_campaigns(project)
    for p in problems:
        print(f"Problem in {p.file}: {p.message}", file=sys.stderr)
    if args.action == "list":
        if not campaigns:
            print("No review campaigns. Add one as reviews/<name>.yaml; see 'termloom review --help'.")
        for c in campaigns:
            state = "active" if c.active() else "ended"
            until = f", until {c.deadline}" if c.deadline else ""
            print(f"{c.id}: {c.title} ({len(c.terms)} terms, {state}{until})")
        return 1 if problems else 0

    from ..adapters.github_api import GitHubAPI, GitHubError, login
    from ..files.config import public_url

    chosen = [c for c in campaigns if not args.names or c.id in args.names]
    unknown = set(args.names) - {c.id for c in campaigns}
    if unknown:
        print(f"Error: unknown campaign(s): {', '.join(sorted(unknown))}", file=sys.stderr)
        return 2
    api = GitHubAPI.from_env(cfg) if os.environ.get("GITHUB_ACTIONS") else login(cfg)
    if api is None:
        print(f"Error: no GitHub login. Run 'gh auth login --hostname {cfg.github.hostname}' or set GITHUB_TOKEN.",
              file=sys.stderr)
        return 2
    failed = False
    for c in chosen:
        try:
            print(f"{c.id}: {sync_campaign(api, project, c, public_url(cfg))}")
        except GitHubError as exc:
            print(f"{c.id}: Error: {exc}", file=sys.stderr)
            failed = True
    return 1 if failed or problems else 0


def cmd_comment(args) -> int:
    from ..adapters.github_api import GitHubAPI, GitHubError, upsert_comment

    cfg = _config(args)
    body = Path(args.body_file).read_text(encoding="utf-8")
    try:
        print(upsert_comment(GitHubAPI.from_env(cfg), args.number, args.marker, body), "comment")
    except GitHubError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    return 0


def cmd_notify(args) -> int:
    import json
    import os
    import urllib.error

    from ..services.notify import notification, send

    cfg = _config(args)
    secret = os.environ.get("TERMLOOM_NOTIFY_SECRET", "")
    if not (cfg.feedback.enabled and cfg.feedback.notify and secret):
        print("Email notifications are off (feedback.notify in ontology.yaml, and the TERMLOOM_NOTIFY_SECRET secret).")
        return 0
    event = json.loads(Path(args.event or os.environ.get("GITHUB_EVENT_PATH", "")).read_text(encoding="utf-8"))
    payload = notification(event, args.event_name or os.environ.get("GITHUB_EVENT_NAME", ""))
    if payload is None:
        print("Nothing to tell: not website feedback, or not a reply or closing.")
        return 0
    try:
        result = send(cfg, payload, secret)
    except (urllib.error.URLError, OSError, ValueError) as exc:
        print(f"Error: the feedback bot could not be reached: {exc}", file=sys.stderr)
        return 1
    print("Sender emailed." if result.get("sent") else "The sender didn't ask to be told.")
    return 0


def cmd_setup_github(args) -> int:
    from .github_setup import setup_github

    cfg = _config(args)
    try:
        for line in setup_github(cfg, pages=not args.no_pages):
            print(line)
    except RuntimeError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2
    return 0


def cmd_pages(args) -> int:
    import os

    from ..adapters.github_api import GitHubAPI, GitHubError
    from ..files.config import public_url
    from ..publishing.pages import PagesError, preview_path, update_pages, update_pages_api

    cfg = _config(args)
    path = preview_path(args.preview) if args.preview else ""
    if args.action == "mode":
        print(cfg.site_publishing)
        return 0
    if args.action == "url":
        base = public_url(cfg)
        if not base and os.environ.get("GITHUB_TOKEN"):
            try:  # e.g. Enterprise Server or a privately published site: ask GitHub
                base = GitHubAPI.from_env(cfg).request("GET", "pages")["html_url"].rstrip("/") + "/"
            except (GitHubError, KeyError, TypeError):
                base = ""
        if not base:
            print("Error: set site.url in ontology.yaml (termloom setup-github does this).", file=sys.stderr)
            return 2
        print(f"{base}{path}/" if path else base)
        return 0
    method = args.method
    if method == "auto":
        method = "api" if os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("GITHUB_TOKEN") else "git"
    if args.action == "publish":
        if not args.site or not Path(args.site).is_dir():
            print("Error: give the folder with the built website, e.g. 'termloom pages publish _site'.", file=sys.stderr)
            return 2
        site, message = Path(args.site).resolve(), (f"Preview of pull request #{args.preview}" if args.preview else "Publish website")
    else:
        if not args.preview:
            print("Error: 'pages remove' needs --preview N.", file=sys.stderr)
            return 2
        site, message = None, f"Remove preview of pull request #{args.preview}"
    try:
        if method == "api":
            api = GitHubAPI.from_env(cfg)
            server = os.environ.get("GITHUB_SERVER_URL") or cfg.github.web_url
            changed = update_pages_api(api, site, path, message, git_url=f"{server.rstrip('/')}/{api.repo}.git")
        else:
            changed = update_pages(cfg.root, site, path, message)
    except (PagesError, GitHubError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    print(("Updated" if changed else "No changes to") + f" the gh-pages branch{f' ({path})' if path else ''}.")
    return 0


def cmd_rename(args) -> int:
    from ..changes.rename import rename, write

    cfg = _config(args)
    result = rename(cfg, args.old, args.new)
    if result.problems:
        for p in result.problems:
            print(p, file=sys.stderr)
        return 1
    short = cfg.all_prefixes()

    def curie(v: str) -> str:
        hits = [f"{k}:{v[len(ns):]}" for k, ns in short.items() if k and v.startswith(ns) and v != ns]
        return min(hits, key=len) if hits else v

    print(f"{result.name}: {curie(result.old)} becomes {curie(result.new)}.")
    for path in sorted(result.changes):
        what = ("new file" if path in result.created else "the old identifier: deprecated, renamed" if path == result.home
                else "now uses the new identifier")
        print(f"  {path}  ({what})")
    for k in result.kept:
        print(f"  ! {k['path']} still uses the old identifier and can't be changed here", file=sys.stderr)
    if args.dry_run:
        print(f"Would change {len(result.changes)} files (nothing written: --dry-run).")
        return 0
    write(cfg, result)
    print("Run 'termloom validate', then commit on a branch and open a pull request. The old identifier stays, "
          "deprecated and replaced by the new one, so links and data that use it learn where it went.")
    return 0


def cmd_merge(args) -> int:
    from ..changes.bundle import check_output, merge

    cfg = _config(args)
    out = Path(args.output) if args.output else cfg.root / "dist" / "edit" / f"{cfg.prefix}.ttl"
    check_output(cfg, out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(merge(cfg, args.module), encoding="utf-8")
    print(f"Wrote {out}")
    print("Open it in your ontology tool, save it as Turtle, then run: termloom split " + str(out)
          + (" --module " + " --module ".join(args.module) if args.module else ""))
    return 0


def cmd_split(args) -> int:
    from ..changes.bundle import read_edited, split

    cfg = _config(args)
    r = split(cfg, read_edited(Path(args.file)), args.module, args.allow_delete, args.dry_run)
    def rel(p):
        return p.relative_to(cfg.root).as_posix()

    if r.problems:
        print("Nothing was changed, because:")
        for p in r.problems:
            print(f"  - {p}")
        return 1
    dry = args.dry_run
    for p in r.changed:
        print(f"{'Would change' if dry else 'Changed'}: {rel(p)}")
    for p in r.added:
        print(f"{'Would add' if dry else 'Added'}: {rel(p)}")
    for p in r.removed:
        if args.allow_delete:
            print(f"{'Would delete' if dry else 'Deleted'}: {rel(p)}")
        else:
            print(f"Kept (its terms are no longer in the file; use --allow-delete to delete it): {rel(p)}")
    for what in r.ignored:
        print(f"Ignored {what} (added by the editing tool; not part of the vocabulary files)")
    if not (r.changed or r.added or (r.removed and args.allow_delete)):
        print("No changes.")
    elif not args.dry_run:
        print("Next: termloom validate, then commit the changes and open a pull request.")
    return 0


def cmd_layout(args) -> int:
    from ..files.layout import relayout, shared_files

    cfg = _config(args)
    moves = relayout(cfg, args.module, args.layout, args.dry_run)
    for m in moves:
        print(f"{'Would move' if args.dry_run else 'Moved'} {m.source.relative_to(cfg.root)} -> {m.target.relative_to(cfg.root)}")
    if not args.dry_run:
        print(f"Module '{args.module}' now uses the layout '{args.layout}' ({len(moves)} file(s) moved; ids are unchanged).")
    shared = shared_files(cfg, cfg.module(args.module))
    if shared:
        print(f"Left {len(shared)} file(s) with several terms where they are; 'termloom tidy' gives each term its own "
              "file in this layout.")
    return 0


def cmd_tidy(args) -> int:
    from ..changes.tidy import apply, plan

    cfg = _config(args)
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


def cmd_suggestion(args) -> int:
    from ..adapters.github_api import GitHubAPI, GitHubError
    from ..files.project import load_project
    from ..services.suggestions import apply_suggestion

    cfg = _config(args)
    try:
        api = GitHubAPI.from_env(cfg)
        for line in apply_suggestion(api, cfg, load_project(cfg), args.issue, args.by or "", args.dry_run):
            print(line)
    except GitHubError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    return 0


def cmd_suggest(args) -> int:
    from rdflib.namespace import SKOS

    from ..files.namespaces import CMNS_AV
    from ..files.project import load_project
    from ..services import ai
    from ..services.suggestions import SuggestionError, find_term

    cfg = _config(args)
    project = load_project(cfg)
    ctx = ai.Context(project)
    module_tasks = ("duplicates", "terms", "questions")
    try:
        assistant = ai.Assistant(cfg.ai)
        if args.task in module_tasks or not args.term:
            module_id = args.module or (cfg.modules[0].id if len(cfg.modules) == 1 else "")
            if module_id not in {m.id for m in cfg.modules}:
                print("Name the module with --module" + (f" ({', '.join(m.id for m in cfg.modules)})."
                                                         if cfg.modules else "."), file=sys.stderr)
                return 2
        if args.task in ("definition", "translations", "synonyms", "broader", "usage") and not args.term:
            # Every term of the module that lacks it (at most --limit).
            def lacks(c) -> bool:
                if args.task == "definition":
                    return not ctx.text(c, SKOS.definition)
                if args.task == "translations":
                    return any(not ctx.text(c, SKOS.prefLabel, lang) for lang in (args.lang or cfg.languages))
                if args.task == "synonyms":
                    return not ctx.texts(c, SKOS.altLabel)
                if args.task == "usage":  # no usage rule yet, and a term it may be mixed up with
                    return not ctx.texts(c, CMNS_AV.usageNote) and bool(ai.confusable(ctx, c))
                return not ctx.broader(c)
            terms = [c for c in ctx.in_module(module_id) if lacks(c)][:args.limit]
            if not terms:
                print(f"Every term in {module_id} has one already.")
                return 0
        else:
            terms = [find_term(project, args.term)] if args.term else []
        if args.task == "definition":
            drafts = ai.definitions(project, assistant, terms)
        elif args.task == "translations":
            drafts = ai.translations(project, assistant, terms, args.lang or None)
        elif args.task == "synonyms":
            drafts = [d for t in terms for d in ai.synonyms(project, assistant, t)]
        elif args.task == "broader":
            drafts = [d for t in terms for d in ai.broader(project, assistant, t)]
        elif args.task == "usage":
            drafts = ai.usage_rules(project, assistant, terms)
        elif args.task == "duplicates":
            drafts = ai.duplicates(project, assistant, module_id, args.limit)
        elif args.task == "terms":
            if not args.source:
                print("Give the document to find terms in: --from report.md", file=sys.stderr)
                return 2
            drafts = ai.new_terms(project, assistant, module_id, ai.read_document(Path(args.source)), args.limit)
        else:
            drafts = ai.questions(project, assistant, module_id, args.limit)
    except (ai.AIError, SuggestionError, OSError) as exc:
        print(exc, file=sys.stderr)
        return 1
    checked = "; ".join(f"{k}: {kept} of {answered} passed termloom's checks"
                        for k, (answered, kept) in assistant.tally.items() if answered)
    if not drafts:
        print("No suggestions." + (f" ({checked})" if checked else ""))
        return 0
    print(f"Suggested by AI ({assistant.model}). Check them before using any." + (f" ({checked})" if checked else "")
          + "\n")
    for d in drafts:
        print(f"- {d.sentence(ctx)}")
        if d.why:
            print(f"    {d.why}")
        if d.quote:
            print(f"    From the document: \"{d.quote}\"")
    if args.task == "questions" and args.write:
        path = ai.write_questions(project, module_id, drafts, assistant.model, run=assistant.run,
                                  tally=assistant.tally.get("question"))
        print(f"\nAdded to {path.relative_to(cfg.root)}, without queries. Keep the good ones and commit.")
    elif args.issues:
        from ..adapters.github_api import GitHubAPI, GitHubError

        if args.task == "questions":
            print("Questions go into the questions file: use --write instead.", file=sys.stderr)
            return 2
        try:
            from ..adapters.github_api import ensure_label
            from ..model.provenance import AI_LABEL

            api = GitHubAPI.from_env(cfg)
            ensure_label(api, AI_LABEL, "8250DF", "Drafted by AI (termloom suggest); a person decides")
            by = os.environ.get("TERMLOOM_ASKED_BY", "")
            print()
            for d in drafts:
                made = api.request("POST", "issues", ai.issue(ctx, d, assistant.model, by, run=assistant.run,
                                                                  tally=assistant.tally.get(d.kind)))
                print(f"Opened #{made['number']}: {made['title']}")
        except GitHubError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1
    else:
        print("\nNothing was changed. Add --issues to open them as feedback issues for review"
              + (", or --write to add them to the questions file." if args.task == "questions" else "."))
    return 0


def cmd_reason(args) -> int:
    from ..files.project import load_project
    from ..services.reason import REASONERS, ReasonError, reason
    from ..services.validate import ERROR, Issue, format_issues

    cfg = _config(args)
    which = args.reasoner or cfg.reasoner or "hermit"
    try:
        findings = reason(load_project(cfg), which, args.robot or "", args.timeout)
    except ReasonError as e:
        print(f"Error: {e}", file=sys.stderr)
        return 2
    if not findings:
        print(f"{REASONERS[which]} found no problems: every class can have members, and nothing contradicts.")
        return 0
    issues = [Issue(ERROR, "reasoner", f.message, f.focus, f.file) for f in findings]
    print(format_issues(issues, args.format))
    return 1


def cmd_release(args) -> int:
    from ..publishing import release

    cfg = _config(args)
    if args.action == "prepare":
        if not args.version:
            print("Give the new version: termloom release prepare 1.2.0" + (f" (now {cfg.version})" if cfg.version else ""),
                  file=sys.stderr)
            return 2
        try:
            done = release.prepare(cfg, args.version)
        except (release.ReleaseError, RuntimeError) as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1
        print(f"Version {done.version}" + (f" (was {done.previous})" if done.previous else "") + ". Release notes:\n")
        print(done.notes)
        print("Changed " + " and ".join(str(f.relative_to(cfg.root)) for f in done.files) + ". Edit the notes if you like, "
              f"then open a pull request. When it is merged, the Release workflow creates {done.tag} with the release files.")
        return 0
    from ..files.project import load_project

    if not cfg.version:
        print("No version yet: run 'termloom release prepare 1.0.0' first.", file=sys.stderr)
        return 1
    project = load_project(cfg)
    if project.errors:
        print("Some files can't be read; run 'termloom validate'.", file=sys.stderr)
        return 1
    out = Path(args.out).resolve() if args.out else cfg.root / "dist" / "release"
    files = release.write_files(project, out)
    notes_path = Path(args.notes).resolve() if args.notes else out.parent / "release-notes.md"
    notes_path.write_text(release.section(cfg, cfg.version) or f"Version {cfg.version}.\n", encoding="utf-8")
    tag = release.tag_name(cfg, cfg.version)
    for f in files:
        print(f"Wrote {f}")
    print(f"Wrote {notes_path}")
    if args.action == "publish":
        from ..adapters.github_api import GitHubAPI, GitHubError

        try:
            made = release.publish(cfg, GitHubAPI.from_env(cfg), files, notes_path.read_text(encoding="utf-8"),
                                   os.environ.get("GITHUB_SHA", ""))
        except GitHubError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1
        print(f"Released {tag}: {made['html_url']}" if made else f"{tag} was released already; nothing to do.")
    else:
        print(f"Tag: {tag}")
    return 0


def cmd_upgrade(args) -> int:
    from . import upgrade

    cfg = _config(args)
    try:
        plan = upgrade.plan(cfg)
        print(upgrade.render(plan))
        if not plan.changes:
            print(f"The files termloom made are up to date with termloom {__version__}.")
        elif args.dry_run:
            print("Nothing was changed (--dry-run).")
        else:
            upgrade.check_undoable(cfg, plan.changes)
            many = f"{len(plan.changes)} file{'s' if len(plan.changes) > 1 else ''}"
            if not args.yes:
                if not sys.stdin.isatty():
                    print("Nothing was changed. Run it with --yes to make these changes.")
                    return 1
                if input(f"Change {many}? [y/N] ").strip().lower() not in ("y", "yes"):
                    print("Nothing was changed.")
                    return 1
            upgrade.apply(plan.changes)
            print(f"Changed {many}. Look at them with git diff, then commit them and open a pull request. Once it is merged, "
                  "the website is published again.")
    except upgrade.UpgradeError as exc:
        print(f"Nothing was changed. {exc}", file=sys.stderr)
        return 1
    if todo := upgrade.left_to_do(cfg, plan):
        print("\nLeft for you:")
        for line in todo:
            print(f"  - {line}")
    return 0


def cmd_doctor(args) -> int:
    from .doctor import FAIL, Doctor, login, render

    cfg = _config(args)
    checks = Doctor(cfg, login(cfg)).run()
    print(render(cfg, checks))
    return 1 if any(c.status == FAIL for c in checks) else 0


def build_parser() -> argparse.ArgumentParser:
    # The help texts are also the documentation's command reference (scripts/docs.py).
    p = argparse.ArgumentParser(prog="termloom", description="Build, check, publish and review Git-based ontologies.")
    p.add_argument("--version", action="version", version=f"termloom {__version__}", help="show termloom's version")
    p.add_argument("-C", "--project", help="project folder (default: the nearest folder upwards with an ontology.yaml)")
    sub = p.add_subparsers(dest="command", required=True)

    s = sub.add_parser("init", help="create a new ontology repository")
    s.add_argument("directory", nargs="?", default=".", help="folder to create it in (default: the current folder)")
    s.add_argument("--title", required=True, help="the vocabulary's name")
    s.add_argument("--base-iri", required=True, help="start of every term's identifier, e.g. https://data.example.com/def/")
    s.add_argument("--prefix", required=True, help="short name for the base IRI, e.g. ex")
    s.add_argument("--repo", help="GitHub repository as owner/name; enables the feedback buttons and the editor")
    s.add_argument("--description", help="one or two sentences about the vocabulary")
    s.add_argument("--tool-spec", default=None, help="what the workflows install (default: this release's minor version from PyPI, "
                   "such as termloom~=0.2.0; or termloom==0.2.1, or a Git address)")
    s.add_argument("--force", action="store_true", help="write into a folder that isn't empty")
    s.add_argument("--host", default="github.com",
                   help="GitHub server: github.com, <company>.ghe.com, or your GitHub Enterprise Server")
    s.set_defaults(func=cmd_init)

    s = sub.add_parser("add-module", help="add a module (concept scheme) to the project")
    s.add_argument("id", help="the module's identifier, e.g. warehousing")
    s.add_argument("--title", help="the module's name (default: the id)")
    s.add_argument("--stage", default="vocabulary", choices=list(STAGES), help="maturity stage")
    s.add_argument("--steward", help="who looks after it, e.g. @github-user")
    s.add_argument("--description", help="a sentence about what the module covers")
    s.set_defaults(func=cmd_add_module)

    s = sub.add_parser("add", help="add a term")
    s.add_argument("--module", required=True, help="module the term belongs to")
    s.add_argument("--label", required=True, help="the term's name in the default language")
    s.add_argument("--id", help="identifier (default: made from the name, e.g. bonded-warehouse)")
    s.add_argument("--definition", help="one or two sentences: the kind of thing, then what makes it different")
    s.add_argument("--broader", action="append", help="id or name of a broader term")
    s.add_argument("--related", action="append", help="id or name of a related term")
    s.add_argument("--synonym", action="append", help="another name people use")
    s.add_argument("--example", action="append", help="an example of the term in use")
    s.add_argument("--status", default="draft", choices=["draft", "approved", "deprecated", "withdrawn"],
                   help="the term's status")
    s.add_argument("--overwrite", action="store_true", help="replace the term's file if it exists")
    s.set_defaults(func=cmd_add)

    s = sub.add_parser("add-class", help="add an OWL class to a module's ontology",
                       description="Writes <module>/_ontology/<Id>.ttl. With --term the class models that term: "
                                   "it gets the term's names and definitions unless you give them, and a link to it.")
    s.add_argument("--module", required=True, help="module the class belongs to")
    s.add_argument("--label", help="the class's name, e.g. Pallet (default: the term's name)")
    s.add_argument("--term", help="the term (id or name) the class models, e.g. pallet")
    s.add_argument("--id", help="identifier (default: made from the name, e.g. PalletJack)")
    s.add_argument("--definition", help="what every member of the class is")
    s.add_argument("--subclass-of", action="append", help="a broader class: id, name, prefix:name or IRI")
    s.add_argument("--rule", action="append", help="what is true of every member, in Manchester syntax, "
                   "e.g. 'hasDriver exactly 1 Person'")
    s.add_argument("--key", action="append", help="properties whose values together identify a member, "
                   "separated by commas, e.g. 'tracking number'")
    s.add_argument("--divided-into", action="append", help="kinds without overlap that make up the class, "
                   "separated by commas, e.g. 'Road shipment, Rail shipment'")
    s.add_argument("--defined-as", action="append", help="a full definition in Manchester syntax, "
                   "e.g. \"Vehicle and (hasDriver some Person)\"")
    s.add_argument("--status", default="draft", choices=["draft", "approved", "deprecated", "withdrawn"],
                   help="the class's status")
    s.set_defaults(func=cmd_add_class)

    s = sub.add_parser("add-individual", help="add an individual (a named member of a class) to a module's ontology",
                       description="Writes <module>/_individuals/<id>.ttl, with the IRI individuals.iri + id. For "
                                   "named things the ontology itself needs, such as transport modes or units.")
    s.add_argument("--module", required=True, help="module the individual belongs to")
    s.add_argument("--label", required=True, help="its name, e.g. Road transport")
    s.add_argument("--type", action="append", help="a class it is a member of: id, name, prefix:name or IRI "
                                                   "(repeatable; at least one)")
    s.add_argument("--id", help="identifier (default: made from the name, e.g. road-transport)")
    s.add_argument("--definition", help="what it is")
    s.add_argument("--value", action="append", help="a value: property=value, such as 'max speed=90' or "
                                                    "'operated by=speedy-freight' (repeatable)")
    s.add_argument("--same-as", action="append", help="the same individual under another name, e.g. in another "
                   "dataset: id, name, prefix:name or IRI")
    s.add_argument("--different-from", action="append", help="an individual that is surely not this one")
    s.add_argument("--status", default="draft", choices=["draft", "approved", "deprecated", "withdrawn"],
                   help="its status")
    s.set_defaults(func=cmd_add_individual)

    s = sub.add_parser("add-property", help="add an OWL property to a module's ontology",
                       description="Writes <module>/_ontology/<id>.ttl. An object property links things (a truck "
                                   "has a driver); a datatype property holds a value (a pallet has a weight).")
    s.add_argument("--module", required=True, help="module the property belongs to")
    s.add_argument("--label", required=True, help="the property's name, e.g. has driver")
    s.add_argument("--id", help="identifier (default: made from the name, e.g. hasDriver)")
    s.add_argument("--kind", choices=["object", "datatype", "annotation"],
                   help="default: datatype when the range is a datatype, else object")
    s.add_argument("--definition", help="what the property means")
    s.add_argument("--domain", action="append", help="the class whose members have this property")
    s.add_argument("--range", help="a class, or a datatype: text, number, whole number, yes/no, date, "
                                   "date and time, link, or xsd:...; with limits: 'whole number[>= 0]', "
                                   "'text[maxLength 8]'")
    s.add_argument("--subproperty-of", action="append", help="a broader property")
    s.add_argument("--inverse-of", help="the property in the other direction (object properties)")
    s.add_argument("--characteristic", action="append", choices=["functional", "identifies", "transitive", "symmetric",
                                                                  "asymmetric", "irreflexive", "reflexive"],
                   help="functional: at most one value; identifies: no two things have it to the same thing; "
                        "transitive: passes along; symmetric: both ways; asymmetric: never both ways; "
                        "irreflexive: never to itself; reflexive: always to itself")
    s.add_argument("--same-as", action="append", help="a property that means exactly the same")
    s.add_argument("--disjoint-with", action="append", help="a property that never links the same two things")
    s.add_argument("--chain", action="append", help="properties one after the other that imply this one, "
                   "separated by commas, e.g. 'has parent, has parent' for has grandparent")
    s.add_argument("--status", default="draft", choices=["draft", "approved", "deprecated", "withdrawn"],
                   help="the property's status")
    s.set_defaults(func=cmd_add_property)

    s = sub.add_parser("import-csv", help="import terms from a spreadsheet (CSV)")
    s.add_argument("file", help="CSV file with a header row; see the spreadsheet guide for the columns")
    s.add_argument("--module", help="module for rows without a 'module' column")
    s.add_argument("--overwrite", action="store_true", help="replace terms that already exist")
    s.set_defaults(func=cmd_import_csv)

    s = sub.add_parser("export-sheet", help="export terms to a spreadsheet (Excel or CSV) to edit and import back")
    s.add_argument("--module", action="append", help="the module to export (repeat for several; default: all)")
    s.add_argument("-o", "--output", help="the file to write, .xlsx or .csv (default: <module>.xlsx)")
    s.set_defaults(func=cmd_export_sheet)

    s = sub.add_parser("import-sheet", help="import changed and new terms from a spreadsheet made by export-sheet")
    s.add_argument("file", help="the .xlsx or .csv file")
    s.add_argument("--module", help="the module of new terms, for a sheet without a 'module' column")
    s.add_argument("--dry-run", action="store_true", help="only list what would change")
    s.set_defaults(func=cmd_import_sheet)

    s = sub.add_parser("new-from-pattern", help="create many similar terms or classes from a pattern (patterns/) and a spreadsheet")
    s.add_argument("pattern", help="the pattern: its file name in patterns/, such as shipment-by-mode")
    s.add_argument("rows", help="a .csv or .xlsx file: a column per field of the pattern (its id or title), a row per term or class")
    s.add_argument("--module", help="the module to create them in (default: the pattern's module, else the first)")
    s.add_argument("--dry-run", action="store_true", help="only list what would be created")
    s.set_defaults(func=cmd_new_from_pattern)

    s = sub.add_parser("external", help="use another ontology or vocabulary read-only (schema.org, PROV, ...)")
    s.add_argument("action", choices=["add", "remove", "list"])
    s.add_argument("name", nargs="?", help="a known ontology (schema, prov, org, dcat, foaf, locn, rdfs, skos, dcterms, qudt), or a file or "
                                           "web address (then give --prefix and --namespace); for remove: its prefix")
    s.add_argument("--prefix", help="its short name, such as gist")
    s.add_argument("--namespace", help="the start of its identifiers, such as https://w3id.org/semanticarts/ns/ontology/gist/")
    s.add_argument("--title", help="its name, shown in the editor")
    s.add_argument("--source", help="download from here instead (for a known ontology)")
    s.set_defaults(func=cmd_external)

    s = sub.add_parser("data", help="pin the binding manifests of the data sources that use the vocabulary "
                       "(data in ontology.yaml; a dbt project's manifest.json is read as one), and say what changed")
    s.add_argument("action", choices=["pull", "list"])
    s.add_argument("name", nargs="?", help="for pull: only this source (default: all)")
    s.set_defaults(func=cmd_data)

    s = sub.add_parser("fmt", help="format Turtle files canonically")
    s.add_argument("paths", nargs="*", help="files to format (default: all of the project's .ttl files)")
    s.add_argument("--check", action="store_true", help="only report files that need formatting")
    s.set_defaults(func=cmd_fmt)

    s = sub.add_parser("validate", help="check the ontology and report problems in plain language")
    s.add_argument("--format", default="text", choices=["text", "github", "markdown", "json"],
                   help="text for people, github for annotations in workflows, markdown for comments, json for tools")
    s.add_argument("--strict", action="store_true", help="fail on warnings too")
    s.add_argument("--data", nargs="+", metavar="FILE", help="check these data files against the SHACL rules (the "
                   "classes' checks on data) instead of checking the ontology")
    s.set_defaults(func=cmd_validate)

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

    s = sub.add_parser("diff", help="summarise changes against a Git revision, what they do (test cards, consequences) "
                       "and who reviews them")
    s.add_argument("--base", required=True, help="the revision to compare with, e.g. origin/main")
    s.add_argument("--head", help="Git revision (default: working tree)")
    s.set_defaults(func=cmd_diff)

    s = sub.add_parser("route", help="is a change minor or major, and whose approval does it need (module stewards)")
    s.add_argument("--base", required=True, help="the revision to compare with, e.g. origin/main")
    s.add_argument("--head", help="Git revision (default: working tree)")
    s.add_argument("--format", default="text", choices=["text", "json"], help="text for people, json for tools")
    s.add_argument("--pr", help="the pull request's number (needs GITHUB_TOKEN)")
    s.add_argument("--label", action="store_true", help="label the pull request 'minor change' or 'major change'")
    s.add_argument("--check", action="store_true", help="fail while a major change waits for a steward's approval")
    s.set_defaults(func=cmd_route)

    s = sub.add_parser("waiting", help="open suggestions and pull requests, by how long they have waited for a decision; "
                       "--escalate asks the steward, then review.escalate_to")
    s.add_argument("--format", default="text", choices=["text", "markdown", "json"], help="text, markdown or json")
    s.add_argument("--escalate", action="store_true", help="comment on what waited too long, once per step (needs "
                   "GITHUB_TOKEN with issues and pull requests: write)")
    s.add_argument("--today", help="count up to this date instead of today (YYYY-MM-DD)")
    s.set_defaults(func=cmd_waiting)

    s = sub.add_parser("codeowners", help="write .github/CODEOWNERS from the modules' stewards")
    s.add_argument("--check", action="store_true", help="only say whether it is current (exit 1 if not)")
    s.set_defaults(func=cmd_codeowners)

    for name, func, helptext in (("build", cmd_build, "build the static website"),
                                 ("serve", cmd_serve, "build and preview the website locally")):
        s = sub.add_parser(name, help=helptext)
        s.add_argument("--out", help="output folder (default: dist/site)")
        s.add_argument("--site-url", help="public URL of the site (used in feedback links)")
        s.add_argument("--preview-base", metavar="REF",
                       help="build a preview of the changes since this Git revision, e.g. origin/main")
        s.add_argument("--preview-number", metavar="N", help="pull-request number of the preview")
        s.add_argument("--full", action="store_true",
                       help="make every page again (by default only the pages a change may affect, after a first build)")
        if name == "serve":
            s.add_argument("--port", type=int, default=8000, help="port on this computer")
            s.add_argument("--no-browser", action="store_true", help="don't open a browser")
        s.set_defaults(func=func)

    s = sub.add_parser("provenance", help="the text AI drafted and people accepted: list, check a pull request, prune",
                       description="termloom records text an AI drafted and a person accepted under provenance/; "
                       "a record holds while the text is exactly as accepted.")
    s.add_argument("action", choices=["list", "check", "prune", "yield"],
                   help="list the records that hold; check that every AI commit since --base recorded its text; "
                        "prune the records that no longer hold; yield: how each kind of AI suggestion fares")
    s.add_argument("--base", default="origin/main", help="check: the branch the changes are compared with")
    s.add_argument("--head", help="check: the revision to check (default: the files as they are)")
    s.add_argument("--format", choices=["text", "markdown", "json"], default="text", help="yield: how to print it")
    s.add_argument("--no-github", action="store_true", help="yield: don't ask GitHub for the AI issues")
    s.set_defaults(func=cmd_provenance)

    s = sub.add_parser("mcp", help="serve the vocabulary to AI assistants (an MCP server, over stdin and stdout)",
                       description="A local MCP server that AI assistants such as Claude Code start themselves: it "
                       "answers from the project's files and pinned data manifests, and makes no network calls. "
                       "Add it to an assistant with, for example: claude mcp add termloom -- termloom -C <project> mcp")
    s.add_argument("--allow-proposals", action="store_true",
                   help="offer propose_change: the assistant may commit a proposed change on a new local branch "
                        "proposal/... (never the checked-out or default branch; nothing is pushed)")
    s.add_argument("--usage-log", nargs="?", const="text", choices=["text", "counts"],
                   help="keep a log of what assistants ask, on this computer (.termloom/usage.jsonl, not committed), "
                        "for termloom gaps, and offer them report_feedback; 'counts' keeps no text of what was asked. "
                        "E-mail addresses and keys are removed; nothing is sent")
    s.add_argument("--keep-days", type=int, default=30, help="days the usage log keeps what was asked (default 30)")
    s.set_defaults(func=cmd_mcp)

    s = sub.add_parser("gaps", help="what AI assistants looked for in the vocabulary and didn't find (from the "
                       "usage log of termloom mcp --usage-log)",
                       description="Reads the usage log that termloom mcp --usage-log keeps on this computer: what "
                       "assistants searched for and didn't find (with what comes closest), what they reported "
                       "with report_feedback, by module and its steward, and what they asked for most. Nothing is "
                       "sent anywhere.")
    s.add_argument("--days", type=int, default=30, help="the last so many days (default 30)")
    s.add_argument("--json", action="store_true", help="as JSON, for programs")
    s.set_defaults(func=cmd_gaps)

    s = sub.add_parser("vault", help="make the articles folder an Obsidian vault: a card per term, so [[links]] to "
                       "terms open and complete there",
                       description="Writes <articles>/_terms/<id>.md for every term (its names, definition, broader and "
                       "related terms), which Git ignores and termloom never reads; adds Obsidian's personal files to "
                       ".gitignore; and, when the folder has no Obsidian settings yet, writes those that fit termloom.")
    s.set_defaults(func=cmd_vault)

    s = sub.add_parser("edit", help="open the editor in your browser; changes are saved to the project's files")
    s.add_argument("term", nargs="?", help="open this term (its id)")
    s.add_argument("--port", type=int, default=8001, help="port on this computer")
    s.add_argument("--no-browser", action="store_true", help="don't open a browser")
    s.set_defaults(func=cmd_edit)

    s = sub.add_parser("pages", help="publish the website or a pull-request preview to the gh-pages branch")
    s.add_argument("action", choices=["publish", "remove", "url", "mode"],
                   help="publish or remove a site, print its address (url), or print the publishing setting (mode)")
    s.add_argument("site", nargs="?", help="folder with the built website (for publish)")
    s.add_argument("--preview", metavar="N", help="pull-request number: work on preview/pr-N instead of the official site")
    s.add_argument("--method", choices=["auto", "api", "git"], default="auto",
                   help="api: signed commits through the GitHub API (default inside GitHub Actions); git: git push")
    s.set_defaults(func=cmd_pages)

    s = sub.add_parser("comment", help="create or update a bot comment on an issue or pull request")
    s.add_argument("number", help="issue or pull-request number")
    s.add_argument("--marker", required=True, help="name of the comment, e.g. checks or preview")
    s.add_argument("--body-file", required=True, help="file with the comment's text (Markdown)")
    s.set_defaults(func=cmd_comment)

    s = sub.add_parser("notify", help="tell the sender of website feedback about a reply or the closing, by email "
                       "through the feedback bot (used by the notify-senders workflow)")
    s.add_argument("--event", help="the GitHub event as JSON (default: $GITHUB_EVENT_PATH)")
    s.add_argument("--event-name", help="issue_comment or issues (default: $GITHUB_EVENT_NAME)")
    s.set_defaults(func=cmd_notify)

    s = sub.add_parser("suggestion", help="turn an accepted suggestion (a feedback issue) into a pull request")
    s.add_argument("action", choices=["apply"], help="what to do")
    s.add_argument("issue", type=int, help="the issue's number")
    s.add_argument("--by", help="who accepted it (must have write access)")
    s.add_argument("--dry-run", action="store_true", help="only show the change")
    s.set_defaults(func=cmd_suggestion)

    s = sub.add_parser("rename", help="change the identifier (IRI) of a term, class, property or individual")
    s.add_argument("old", help="what to rename: its identifier, prefix:name or IRI")
    s.add_argument("new", help="the new identifier (or prefix:name in the same namespace)")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.set_defaults(func=cmd_rename)

    s = sub.add_parser("merge", help="write all terms into one Turtle file, for tools like Protégé")
    s.add_argument("-o", "--output", help="where to write it (default: dist/edit/<prefix>.ttl)")
    s.add_argument("--module", action="append", help="only this module")
    s.set_defaults(func=cmd_merge)

    s = sub.add_parser("split", help="put an edited merged file back into the term files")
    s.add_argument("file", help="Turtle (.ttl), RDF/XML (.owl, .rdf), N-Triples (.nt) or JSON-LD (.jsonld)")
    s.add_argument("--module", action="append", help="a module the file was merged from")
    s.add_argument("--allow-delete", action="store_true", help="delete files whose terms were removed")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.set_defaults(func=cmd_split)

    s = sub.add_parser("layout", help="change how a module's term files are arranged in folders")
    s.add_argument("module", help="the module's id")
    s.add_argument("layout", choices=["flat", "by-letter"], help="flat: <module>/<id>.ttl; by-letter: <module>/<letter>/<id>.ttl")
    s.add_argument("--dry-run", action="store_true", help="only show what would move")
    s.set_defaults(func=cmd_layout)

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

    s = sub.add_parser("release", help="prepare a release (version and release notes), write the release files, "
                                       "or publish them as a GitHub release")
    s.add_argument("action", choices=["prepare", "files", "publish"],
                   help="prepare: set the version and write the release notes; files: write the release files; "
                        "publish: write them and create the GitHub release and tag, unless it exists (in a workflow)")
    s.add_argument("version", nargs="?", help="prepare: the new version, such as 1.2.0")
    s.add_argument("--out", help="files: the folder for the release files (default: dist/release)")
    s.add_argument("--notes", help="files: where to write the release notes (default: next to the folder)")
    s.set_defaults(func=cmd_release)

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

    s = sub.add_parser("suggest", help="ask AI for drafts (definitions, synonyms, translations, broader terms, "
                                       "usage rules that set terms apart, duplicates, new terms from a document, "
                                       "competency questions) to review; needs ai in ontology.yaml")
    s.add_argument("task", choices=["definition", "synonyms", "translations", "broader", "usage", "duplicates",
                                    "terms", "questions"])
    s.add_argument("term", nargs="?", help="the term (name or id); without it, every term of --module that lacks it")
    s.add_argument("--module", help="the module (for duplicates, terms, questions, and without a term)")
    s.add_argument("--from", dest="source", help="terms: the document to find new terms in (text, Markdown, HTML)")
    s.add_argument("--lang", action="append", help="translations: into this language (repeatable; default: all)")
    s.add_argument("--limit", type=int, default=20, help="at most this many terms or suggestions (default 20)")
    s.add_argument("--issues", action="store_true", help="open each as a feedback issue, marked as made by AI")
    s.add_argument("--write", action="store_true", help="questions: add them to questions/<module>.yaml")
    s.set_defaults(func=cmd_suggest)

    s = sub.add_parser("upgrade", help="bring the files termloom made (workflows, issue forms, ...) to this version",
                       description="Compares the workflows, issue forms, AGENTS.md, the feedback bot and the other files that "
                                   "'termloom init' made with this version's, shows what would change, and asks before it "
                                   "changes anything. A file you changed is left as it is, and you see what is new for it; only "
                                   "the version of termloom that a workflow installs is updated. ontology.yaml, README.md, your "
                                   "SHACL rules, terms and articles are never touched, and nothing is committed.")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.add_argument("--yes", action="store_true", help="don't ask before changing the files")
    s.set_defaults(func=cmd_upgrade)

    s = sub.add_parser("doctor", help="check the repository's GitHub settings and explain what to change")
    s.set_defaults(func=cmd_doctor)

    s = sub.add_parser("setup-github", help="create feedback labels and enable GitHub Pages (uses gh)")
    s.add_argument("--no-pages", action="store_true", help="only create the labels")
    s.set_defaults(func=cmd_setup_github)

    s = sub.add_parser(
        "review", help="review campaigns: list them, or open/update/close their tracking issues on GitHub",
        description="A review campaign asks people to review a set of terms by a deadline. Define one as "
                    "reviews/<name>.yaml with title, description, deadline (YYYY-MM-DD), reviewers (optional) and "
                    "terms (module, status and/or ids). 'sync' opens the tracking issue, which mentions the "
                    "reviewers and shows the progress; after the deadline it closes it. The review-campaigns "
                    "workflow runs 'sync' for you.")
    s.add_argument("action", choices=["list", "sync"], help="list the campaigns, or update their tracking issues")
    s.add_argument("names", nargs="*", help="campaigns to sync (default: all)")
    s.set_defaults(func=cmd_review)

    s = sub.add_parser("triage", help="find the term and steward for a feedback issue body")
    s.add_argument("file", help="file with the issue's text")
    s.add_argument("--title", help="issue title; used when the body names no term")
    s.add_argument("--apply", metavar="ISSUE", help="label, assign and acknowledge this issue on GitHub")
    s.add_argument("--github-output", action="store_true", help="print the result as GitHub Actions step outputs")
    s.set_defaults(func=cmd_triage)
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.func(args)
    except (ConfigError, FileExistsError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2
    except Exception as exc:
        from ..changes.bundle import BundleError
        from ..files.names import AuthoringError
        from ..model.engine import EngineError
        from ..model.ontology import OntologyError

        if isinstance(exc, (AuthoringError, BundleError, OntologyError, EngineError)):
            print(f"Error: {exc}", file=sys.stderr)
            return 2
        raise


if __name__ == "__main__":
    sys.exit(main())
