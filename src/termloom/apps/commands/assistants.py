"""Commands for AI: drafts to review, accepted suggestions, where AI text came from, and the MCP server."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from . import config_of, group


def options_ai(sub) -> None:
    group(sub, "ai", "serve the vocabulary to AI assistants, ask AI for drafts, and see how that goes",
          [options_mcp, options_suggest, options_gaps, options_provenance])


def options_suggest(sub) -> None:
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


def cmd_suggest(args) -> int:
    from rdflib.namespace import SKOS

    from ...files.namespaces import CMNS_AV
    from ...files.project import load_project
    from ...services import ai
    from ...services.suggestions import SuggestionError, find_term

    cfg = config_of(args)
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
        from ...adapters.github_api import GitHubAPI, GitHubError

        if args.task == "questions":
            print("Questions go into the questions file: use --write instead.", file=sys.stderr)
            return 2
        try:
            from ...adapters.github_api import ensure_label
            from ...model.provenance import AI_LABEL

            api = GitHubAPI.from_env(cfg)
            ensure_label(api, AI_LABEL, "8250DF", "Drafted by AI (termloom ai suggest); a person decides")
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


def options_accept(sub) -> None:
    s = sub.add_parser("accept", help="turn an accepted suggestion (a feedback issue) into a pull request")
    s.add_argument("issue", type=int, help="the issue's number")
    s.add_argument("--by", help="who accepted it (must have write access)")
    s.add_argument("--dry-run", action="store_true", help="only show the change")
    s.set_defaults(func=cmd_accept)


def cmd_accept(args) -> int:
    from ...adapters.github_api import GitHubAPI, GitHubError
    from ...files.project import load_project
    from ...services.suggestions import apply_suggestion

    cfg = config_of(args)
    try:
        api = GitHubAPI.from_env(cfg)
        for line in apply_suggestion(api, cfg, load_project(cfg), args.issue, args.by or "", args.dry_run):
            print(line)
    except GitHubError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    return 0


def options_provenance(sub) -> None:
    s = sub.add_parser("record", help="the text AI drafted and people accepted: list, check a pull request, prune",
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


def cmd_provenance(args) -> int:
    from ...model import provenance as prov

    cfg = config_of(args)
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
            print("\nAccept AI text through termloom (an accepted suggestion, the editor, termloom ai serve), which "
                  "records it; or, if a person rewrote it, say so by changing the commit's message.", file=sys.stderr)
            return 1
        return 0
    from rdflib import URIRef

    from ...files.project import load_project

    project = load_project(cfg)
    if args.action == "yield":
        import json

        from ...adapters.github_api import GitHubError, login
        from ...model.provenance import AI_LABEL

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


def options_mcp(sub) -> None:
    s = sub.add_parser("serve", help="serve the vocabulary to AI assistants (an MCP server, over stdin and stdout)",
                       description="A local MCP server that AI assistants such as Claude Code start themselves: it "
                       "answers from the project's files and pinned data manifests, and makes no network calls. "
                       "Add it to an assistant with, for example: claude mcp add termloom -- termloom -C <project> ai serve")
    s.add_argument("--allow-proposals", action="store_true",
                   help="offer propose_change: the assistant may commit a proposed change on a new local branch "
                        "proposal/... (never the checked-out or default branch; nothing is pushed)")
    s.add_argument("--usage-log", nargs="?", const="text", choices=["text", "counts"],
                   help="keep a log of what assistants ask, on this computer (.termloom/usage.jsonl, not committed), "
                        "for termloom ai gaps, and offer them report_feedback; 'counts' keeps no text of what was asked. "
                        "E-mail addresses and keys are removed; nothing is sent")
    s.add_argument("--keep-days", type=int, default=30, help="days the usage log keeps what was asked (default 30)")
    s.set_defaults(func=cmd_mcp)


def cmd_mcp(args) -> int:
    from ..mcp import serve

    return serve(config_of(args), proposals=args.allow_proposals, usage_log=args.usage_log or "",
                 keep_days=args.keep_days)


def options_gaps(sub) -> None:
    s = sub.add_parser("gaps", help="what AI assistants looked for in the vocabulary and didn't find (from the "
                       "usage log of termloom ai serve --usage-log)",
                       description="Reads the usage log that termloom ai serve --usage-log keeps on this computer: what "
                       "assistants searched for and didn't find (with what comes closest), what they reported "
                       "with report_feedback, by module and its steward, and what they asked for most. Nothing is "
                       "sent anywhere.")
    s.add_argument("--days", type=int, default=30, help="the last so many days (default 30)")
    s.add_argument("--json", action="store_true", help="as JSON, for programs")
    s.set_defaults(func=cmd_gaps)


def cmd_gaps(args) -> int:
    """What AI assistants looked for and didn't find, from the usage log termloom ai serve --usage-log keeps."""
    import json

    from ..gaps import gaps, render

    if args.days < 1:
        print("Error: --days is at least 1.", file=sys.stderr)
        return 2
    report = gaps(config_of(args), args.days)
    print(json.dumps(report, ensure_ascii=False, indent=1) if args.json else render(report))
    return 0
