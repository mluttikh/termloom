"""Commands for the project itself: starting one, its modules, and its files and settings on GitHub."""

from __future__ import annotations

import re
import shlex
import sys
from pathlib import Path

from ... import __version__
from ...files.config import AIMS, FOUNDATIONS, load_config
from ..scaffold import PARTS
from . import Stop, config_of, tell


def options_init(sub) -> None:
    s = sub.add_parser("init", help="create a new vocabulary; in a terminal it asks what it needs",
                       description="Makes a folder with the settings, the rules and the GitHub workflows of a new vocabulary. In a terminal it asks "
                                   "for the name and the web address. In a script, give --title and --base-iri.")
    s.add_argument("directory", nargs="?", help="folder to create it in (default: the current folder; it asks when that isn't empty)")
    s.add_argument("--from", dest="source", metavar="FILE", help="a SKOS vocabulary to go on with (.ttl, .rdf, .nt or .jsonld): its terms keep their addresses. "
                   "For one that somebody else looks after, use 'termloom external add' instead")
    use = s.add_mutually_exclusive_group()
    use.add_argument("--in-use", action="store_true", default=None, help="with --from: people use these terms already, so those with a definition are approved")
    use.add_argument("--drafts", dest="in_use", action="store_false", help="with --from: every term without a status is a draft")
    s.add_argument("--language", help="with --from: the language of names that don't say it, and the project's first, such as en")
    s.add_argument("--title", help="the vocabulary's name")
    s.add_argument("--base-iri", help="start of every term's identifier, e.g. https://data.example.com/def/")
    s.add_argument("--prefix", help="short name for the base IRI, e.g. ex (default: made from the title)")
    s.add_argument("--repo", help="GitHub repository as owner/name; enables the feedback buttons and the editor")
    s.add_argument("--description", help="one or two sentences about the vocabulary")
    s.add_argument("--foundation", choices=FOUNDATIONS, help="build on a top-level ontology ('termloom external foundation' explains the choices; "
                   "you can also choose later)")
    s.add_argument("--tool-spec", default=None, help="what the workflows install (default: this release's minor version from PyPI, "
                   "such as termloom~=0.2.0; or termloom==0.2.1, or a Git address)")
    s.add_argument("--force", action="store_true", help="write into a folder that has a vocabulary already")
    s.add_argument("--host", default="github.com",
                   help="GitHub server: github.com, <company>.ghe.com, or your GitHub Enterprise Server")
    s.set_defaults(func=cmd_init)


W3ID = "https://w3id.org/"
ABOUT_ADDRESS = """
Every word gets a web address that never changes, such as {base}pallet. Files, programs and other
vocabularies refer to it, so choose a start that stays yours for years. Nothing has to be there yet.
  - An address of your organisation, such as https://data.your-company.com/def/
  - Or one from w3id.org, a free service for lasting addresses. The suggestion below is one. You
    ask for it at https://github.com/perma-id/w3id.org before you publish; it may be taken."""


def _ask(question: str, default: str, problem=lambda answer: "") -> str:
    """The answer to a question in the terminal; Enter takes the default. It asks again as long as there is a problem."""
    while True:
        answer = input(f"{question} [{default}]: ").strip() or default
        if not (why := problem(answer)):
            return answer
        print(why)


def _ask_for_project(args) -> None:
    """Ask for what `init` needs and wasn't given."""
    from ...files.config import iri_problem
    from ...files.names import slugify

    here = Path.cwd()
    print("A new vocabulary. Press Enter to take the suggestion between brackets.\n")
    if not args.title:
        folder = Path(args.directory).resolve().name if args.directory else ""
        args.title = _ask("What is it called?", folder.replace("-", " ").replace("_", " ").strip().capitalize() or "Our vocabulary")
    slug = slugify(args.title)
    if not args.directory:
        empty = not any(p.name not in (".git", ".DS_Store") for p in here.iterdir())
        args.directory = _ask("In which folder? A dot is this one.", "." if empty else slug)
    if not args.base_iri:
        suggested = f"{W3ID}{slug}/"
        print(ABOUT_ADDRESS.format(base=suggested))

        def problem(answer: str) -> str:
            why = iri_problem(answer if answer.endswith(("/", "#")) else f"{answer}/")
            return f"It {why}." if why else ""

        args.base_iri = _ask("Address", suggested, problem)
    print()


def _bring(args) -> int:
    """`init --from`: a project from a SKOS vocabulary."""
    from ...changes.bundle import read_edited
    from ...changes.from_skos import plan, untagged, without_status
    from ...files.names import slugify
    from ..bring import REPORT, bring, kept, sentence
    from ..scaffold import DEFAULT_SPEC, init_project, short_name

    file = Path(args.source)
    if not file.is_file():
        raise Stop(f"There is no file {args.source}.")
    source = read_edited(file)
    asks, language, in_use = sys.stdin.isatty() and not args.dry_run, args.language or "", args.in_use
    if asks and not language and (n := untagged(source)):
        language = _ask(f"{n:,} names and notes don't say their language. Which one is it?", "en",
                        lambda x: "" if re.fullmatch(r"[a-z]{2,3}(-[a-z0-9]{2,8})*", x.lower()) else "A short code, such as en or nl.")
    if in_use is None and asks and without_status(source):
        in_use = _ask("Are these terms in use already? Then those with a definition are approved, and the others are drafts.", "y",
                      lambda x: "" if x.lower() in ("y", "yes", "n", "no") else "Answer y or n.").lower().startswith("y")
    base = args.base_iri if not args.base_iri or args.base_iri.endswith(("/", "#")) else f"{args.base_iri}/"
    found = plan(source, file.stem, title=args.title or "", base_iri=base or "", language=language, in_use=bool(in_use))
    here = Path.cwd()
    if not args.directory:
        empty = not any(p.name not in (".git", ".DS_Store") and p.resolve() != file.resolve() for p in here.iterdir())
        args.directory = "." if empty else slugify(found.title)
    target = Path(args.directory).resolve()
    if (target / "ontology.yaml").exists() and not args.force:
        raise FileExistsError(f"{target / 'ontology.yaml'} already exists. Choose another folder: termloom init FOLDER --from {args.source}")
    prefix = args.prefix or found.prefix or short_name(found.title)

    def make(root: Path) -> None:
        init_project(root, title=found.title, base_iri=found.base_iri, prefix=prefix, repo=args.repo or "",
                     description=args.description or found.description, tool_spec=args.tool_spec or DEFAULT_SPEC, host=args.host)

    done = bring(found, target, source, file.name, make, dry_run=args.dry_run, force=args.force)
    tell(args, folder=str(target), files={"added": done.files, "changed": [], "removed": []}, terms=found.terms, groups=found.groups,
         kept=kept(found), changed={k: len(v) for k, v in found.changed.items()}, leftOut={k: len(v) for k, v in found.left_out.items()},
         decide={k: len(v) for k, v in found.decide.items()}, errors={rule: n for rule, n, _ in done.wrong})
    print(f"{found.title}, in {', '.join(found.languages)}")
    if found.creators:
        few, more = found.creators[:3], len(found.creators) - 3
        print(f"Made by {'; '.join(x.title for x in few)}{f' and {more} more' if more > 0 else ''}")
    for title, lines in (("Kept", kept(found)), *((t, [sentence(k, len(v)) for k, v in x.items()]) for t, x in (
            ("Changed", found.changed), ("Left out", found.left_out), ("For you to decide", found.decide)))):
        if lines:
            print(f"\n{title}")
            print("\n".join(f"  {x}" for x in lines))
    if done.wrong:
        print("\nMistakes that were in the file, for you to repair")
        print("\n".join(f"  {text}" + (f" And {n - 1:,} more like this." if n > 1 else "") for _, n, text in done.wrong))
    print("\nCompared: what this project publishes says the same as the file, apart from what is listed here.")
    if args.dry_run:
        print(f"Would make {len(done.files)} files in {target} (nothing written: --dry-run).")
        return 0
    print(f"Created {len(done.files)} files in {target}. The whole list of changes is in {REPORT}.")
    if args.foundation:
        from ...files import foundation

        for line in foundation.choose(load_config(target), args.foundation):
            print(line)
    into = "" if target == here else f"cd {shlex.quote(args.directory)}, then "
    print(f"Next: {into}termloom edit, to look at the terms in your browser.")
    print("On GitHub: push the folder, then run 'termloom github setup' (labels and Pages).")
    return 0


def cmd_init(args) -> int:
    from ..scaffold import DEFAULT_SPEC, init_project, short_name

    if args.source:
        return _bring(args)
    if args.language or args.in_use is not None:
        raise Stop("--language, --in-use and --drafts are for a vocabulary that you bring: give its file with --from.")
    asks = not (args.title and args.base_iri)
    if asks and not sys.stdin.isatty():
        raise Stop("termloom init needs --title, the vocabulary's name, and --base-iri, the web address that every word's identifier starts "
                   "with, such as https://data.example.com/def/. In a terminal it asks for them.")
    if args.directory and (Path(args.directory) / "ontology.yaml").exists() and not args.force:  # before any question
        raise FileExistsError(f"{Path(args.directory).resolve() / 'ontology.yaml'} already exists (use --force to overwrite termloom's files)")
    if asks:
        try:
            _ask_for_project(args)
        except (EOFError, KeyboardInterrupt):
            print("\nNothing was made.")
            return 1
    folder = args.directory or "."
    target = Path(folder).resolve()
    prefix = args.prefix or short_name(args.title)
    written = init_project(
        target, title=args.title, base_iri=args.base_iri, prefix=prefix, repo=args.repo or "",
        description=args.description or "", tool_spec=args.tool_spec or DEFAULT_SPEC, force=args.force,
        host=args.host, dry_run=args.dry_run,
    )
    tell(args, folder=str(target), files={"added": [p.relative_to(target).as_posix() for p in written], "changed": [], "removed": []})
    if args.dry_run:
        print("\n".join(f"Would write {p.relative_to(target).as_posix()}" for p in written))
        print(f"Would make {len(written)} files in {target} (nothing written: --dry-run).")
        return 0
    print(f"Created {len(written)} files in {target}")
    cfg = load_config(target)
    if not args.prefix:
        print(f"In the files, {prefix}: stands for {cfg.base_iri}. To shorten it another way, change prefix in ontology.yaml before you add words.")
    if args.foundation:
        from ...files import foundation

        for line in foundation.choose(cfg, args.foundation):
            print(line)
    into = "" if target == Path.cwd() else f"cd {shlex.quote(folder)}, then "
    print(f"Next: {into}termloom edit, to write or bring the first words in your browser.")
    print("Later: termloom check finds mistakes, and termloom serve shows the website.")
    print("On GitHub: push the folder, then run 'termloom github setup' (labels and Pages).")
    if cfg.base_iri.startswith(W3ID):
        print(f"Before you publish: ask for {cfg.base_iri} at https://github.com/perma-id/w3id.org.")
    return 0


def options_add_module(sub) -> None:
    s = sub.add_parser("module", help="add a module: a part of the vocabulary with its own subject and folder")
    s.add_argument("id", help="the module's identifier, e.g. warehousing")
    s.add_argument("--title", help="the module's name (default: the id)")
    s.add_argument("--aim", default="", choices=list(AIMS), help="shared words, or an ontology with classes, relations and rules too "
                   "(default: worked out from what is in the module)")
    s.add_argument("--steward", help="who looks after it, e.g. @github-user")
    s.add_argument("--description", help="a sentence about what the module covers")
    s.add_argument("--question", action="append", default=[], help="a question that it must answer (repeatable)")
    s.set_defaults(func=cmd_add_module)


def cmd_add_module(args) -> int:
    from ...changes.authoring import add_module_to_config
    from ...changes.routing import CODEOWNERS, update_codeowners

    cfg = config_of(args)
    module = add_module_to_config(cfg, args.id, args.title or "", args.aim, args.steward or "",
                                  args.description or "", args.question)
    tell(args, id=module.id, path=module.path)
    print(f"Module '{module.id}' ready in {module.path}/")
    written = update_codeowners(cfg)
    if written:
        print(f"Wrote {CODEOWNERS}, so that GitHub asks the stewards to review.")
    elif written is None:
        print(f"{CODEOWNERS} was written by hand, so it stays as it is. The checks on GitHub want termloom's own: "
              "'termloom github owners' replaces it.")
    return 0


def set_layout(args) -> int:
    from ...files.layout import relayout, shared_files

    cfg = config_of(args)
    moves = relayout(cfg, args.term, args.layout, args.dry_run, args.letters)
    for m in moves:
        print(f"{'Would move' if args.dry_run else 'Moved'} {m.source.relative_to(cfg.root)} -> {m.target.relative_to(cfg.root)}")
    if not args.dry_run:
        letters = cfg.module(args.term).letters
        how = f"{args.layout}' with {letters} letters" if letters > 1 else f"{args.layout}'"
        print(f"Module '{args.term}' now uses the layout '{how} ({len(moves)} file(s) moved; ids are unchanged).")
    shared = shared_files(cfg, cfg.module(args.term))
    if shared:
        print(f"Left {len(shared)} file(s) with several terms where they are; 'termloom check --only tidy --fix' gives each term its own "
              "file in this layout.")
    return 0


def options_upgrade(sub) -> None:
    s = sub.add_parser("upgrade", help="bring the files termloom made (workflows, issue forms, ...) to this version",
                       description="Compares the workflows, issue forms, AGENTS.md, the feedback bot and the other files that "
                                   "'termloom init' made with this version's, shows what would change, and asks before it "
                                   "changes anything. A file you changed is left as it is, and you see what is new for it; only "
                                   "the version of termloom that a workflow installs is updated. ontology.yaml, README.md, your "
                                   "SHACL rules, terms and articles are never touched, and nothing is committed.")
    s.add_argument("--dry-run", action="store_true", help="only show what would change")
    s.add_argument("--yes", action="store_true", help="don't ask before changing the files")
    s.add_argument("--add", action="append", default=[], choices=list(PARTS), metavar="PART",
                   help="also add the files of an optional part (repeatable): " + "; ".join(f"{k}, {p.about}" for k, p in PARTS.items())
                   + ". Without this, the files of a part come once ontology.yaml switches it on")
    s.set_defaults(func=cmd_upgrade)


def cmd_upgrade(args) -> int:
    from .. import upgrade

    cfg = config_of(args)
    try:
        plan = upgrade.plan(cfg, args.add)
        added = sorted(c.name for c in plan.changes if not c.path.is_file())
        tell(args, files={"added": added, "changed": sorted(c.name for c in plan.changes if c.name not in added), "removed": []},
             kept=sorted(plan.kept), leftForYou=upgrade.left_to_do(cfg, plan))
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
                    raise Stop("Nothing was changed. Run it with --yes to make these changes.")
                if input(f"Change {many}? [y/N] ").strip().lower() not in ("y", "yes"):
                    print("Nothing was changed.")
                    return 1
            upgrade.apply(plan.changes)
            print(f"Changed {many}. Look at them with git diff, then commit them and open a pull request. Once it is merged, "
                  "the website is published again.")
    except upgrade.UpgradeError as exc:
        raise Stop(f"Nothing was changed. {exc}") from exc
    if todo := upgrade.left_to_do(cfg, plan):
        print("\nLeft for you:")
        for line in todo:
            print(f"  - {line}")
    return 0


def options_doctor(sub) -> None:
    s = sub.add_parser("doctor", help="check the repository's GitHub settings and explain what to change")
    s.set_defaults(func=cmd_doctor)


def cmd_doctor(args) -> int:
    from ..doctor import FAIL, Doctor, login, render

    cfg = config_of(args)
    checks = Doctor(cfg, login(cfg)).run()
    tell(args, checks=[{"area": c.area, "status": c.status, "message": c.message, "fix": c.fix or None, "forAdmin": c.admin} for c in checks])
    print(render(cfg, checks))
    return 1 if any(c.status == FAIL for c in checks) else 0


def options_setup_github(sub) -> None:
    s = sub.add_parser("setup", help="create feedback labels and enable GitHub Pages (uses gh)")
    s.add_argument("--no-pages", action="store_true", help="only create the labels")
    s.set_defaults(func=cmd_setup_github)


def cmd_setup_github(args) -> int:
    from ..github_setup import setup_github

    cfg = config_of(args)
    try:
        done = setup_github(cfg, pages=not args.no_pages)
    except RuntimeError as exc:
        raise Stop(str(exc)) from exc
    tell(args, done=done)
    print("\n".join(done))
    return 0


def options_completion(sub) -> None:
    s = sub.add_parser("completion", help="complete commands, options and terms with the Tab key in your terminal",
                       description="Without a shell, it says how to switch it on. With one, it prints the lines for that shell.")
    s.add_argument("shell", nargs="?", choices=["bash", "zsh", "fish"], help="the shell to print the lines for")
    s.set_defaults(func=cmd_completion)


def cmd_completion(args) -> int:
    from ..completion import SCRIPTS, how

    tell(args, script=SCRIPTS.get(args.shell or ""))
    print(SCRIPTS[args.shell] if args.shell else how())
    return 0
