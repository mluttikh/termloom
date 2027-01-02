"""Commands that build, show and publish the website, open the editor, and make releases."""

from __future__ import annotations

import functools
import http.server
import os
import sys
import webbrowser
from pathlib import Path

from ...files.config import CACHE_DIR, CONFIG_FILE
from ...files.released import tag_name
from . import Stop, config_of, group, tell


def _site_options(sub, name: str, func, helptext: str):
    """The options that build and serve share."""
    s = sub.add_parser(name, help=helptext)
    s.add_argument("--out", help="output folder (default: dist/site)")
    s.add_argument("--site-url", help="public URL of the site (used in feedback links)")
    s.add_argument("--preview-base", metavar="REF",
                   help="build a preview of the changes since this Git revision, e.g. origin/main")
    s.add_argument("--preview-number", metavar="N", help="pull-request number of the preview")
    s.add_argument("--full", action="store_true",
                   help="make every page again (by default only the pages a change may affect, after a first build)")
    s.set_defaults(func=func)
    return s


def options_build(sub) -> None:
    _site_options(sub, "build", cmd_build, "build the static website")


def _build(args):
    from ...files.project import load_project
    from ...publishing.site import SiteBuilder

    cfg = config_of(args)
    out = Path(args.out).resolve() if args.out else cfg.root / "dist" / "site"
    cache = cfg.root / CACHE_DIR  # what the last build read and made: the next one does only what changed
    project = load_project(cfg, cache=cache / "parsed.json")
    if project.errors:
        raise Stop("These files can't be read. Fix them first:" + "".join(f"\n  {e.path.relative_to(cfg.root)}: {e.message}" for e in project.errors))
    if args.site_url:
        cfg.site_url = args.site_url
    preview = None
    if getattr(args, "preview_base", None):
        from ...changes.diff import compute_changes
        from ...files.project import load_project_at_revision
        from ...publishing.preview import Preview

        try:
            base = load_project_at_revision(cfg, args.preview_base)
        except Exception as exc:
            raise Stop(f"Can't read the revision '{args.preview_base}': {exc}") from exc
        from ...files.config import public_url
        from ...publishing.pages import preview_path

        number = str(args.preview_number or "")
        official = public_url(cfg)
        discussion = f"{cfg.github.url}/pull/{number}" if number and cfg.github.enabled else ""
        now = {cfg.rel(p): t for p, t in project.texts.items()}
        then = {cfg.rel(p): t for p, t in base.texts.items()}
        before = {p: then.get(p) for p in sorted(set(now) | set(then)) if now.get(p) != then.get(p)}
        preview = Preview(number, compute_changes(base, project), official, discussion, before)
        if cfg.articles_mermaid not in ("cdn", "off"):  # a script: the proposal's own doesn't run beside the website
            from ...files.project import text_at_revision

            file = cfg.root / cfg.articles_mermaid
            preview.own_mermaid = file.is_file() and file.read_text(encoding="utf-8") == text_at_revision(
                cfg, args.preview_base, cfg.articles_mermaid)
        from ...files.project import changed_paths, text_at_revision

        try:
            preview.changed = changed_paths(cfg, args.preview_base)
        except Exception:  # noqa: BLE001 (no Git: no list)
            preview.changed = None
        if cfg.articles_path:  # the articles it adds, changes or deletes, listed on changes.html
            preview.articles = [p for p in preview.changed or [] if p.startswith(cfg.articles_path + "/") and p.lower().endswith(".md")]
            preview.articles_before = {p: text_at_revision(cfg, args.preview_base, p) for p in preview.articles}
        if official and number:
            cfg.site_url = f"{official}{preview_path(number)}/"
            # Only the pages it affects, when the rest is on the website: a proposal to change its branch.
            from ...publishing.preview import every_page_because

            if args.full or preview.changed is None or args.preview_base.removeprefix("origin/") != cfg.github.branch:
                pass
            elif why := every_page_because(cfg, preview.changed):
                print(f"The preview has every page, as the proposal changes {why}.")
            else:
                preview.partial = True
    builder = SiteBuilder(project, out, preview=preview, cache=cache)
    n = builder.build(full=getattr(args, "full", False))
    extra = f" and {builder.ontology_pages} ontology pages (classes, properties, individuals)" if builder.ontology_pages else ""
    total = n + builder.ontology_pages
    redone = f" ({builder.rendered} of them made again, the rest unchanged)" if builder.rendered < total else ""
    tell(args, folder=str(out), pages=total, made=builder.rendered)
    print(f"Built {n} term pages{extra} in {out}{redone}")
    if builder.left_out:
        print(f"The preview has the {total - builder.left_out} of them the proposal may change; links to the others go to the website.")
    from ...publishing.pages import size_note

    if cfg.github.enabled and (note := size_note(out)):
        print(f"Warning: {note}", file=sys.stderr)
    if not preview and not cfg.github.enabled and not cfg.feedback.enabled:  # said here, not to the site's readers
        print("Note: the term pages have no feedback buttons. Add github.repo (or feedback.endpoint) to "
              f"{CONFIG_FILE} to let readers comment and suggest changes.", file=sys.stderr)
    return out


def cmd_build(args) -> int:
    _build(args)
    return 0


def options_serve(sub) -> None:
    s = _site_options(sub, "serve", cmd_serve, "build and preview the website locally")
    s.add_argument("--port", type=int, default=8000, help="port on this computer")
    s.add_argument("--no-browser", "--no-open", action="store_true", help="don't open a browser")


def cmd_serve(args) -> int:
    out = _build(args)
    from ..editing import Server

    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(out))
    Server.allow_reuse_address = True
    try:
        httpd = Server(("127.0.0.1", args.port), handler)
    except OSError as exc:
        raise Stop(f"Could not show the website on port {args.port}: {exc}. Try --port.") from exc
    with httpd:
        url = f"http://127.0.0.1:{args.port}/index.html"
        print(f"Serving {out} at {url}  (Ctrl+C to stop)")
        if not args.no_browser:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
    return 0


OTHER_WAYS = {"protege": "one Turtle file to edit in a tool such as Protégé; 'termloom convert from' brings it back",
              "obsidian": "the articles folder as an Obsidian vault: a card per term, so [[links]] to terms open and complete there"}


def options_convert(sub) -> None:
    from .terms import options_split

    group(sub, "convert", "write the vocabulary in another format, or bring an edited file back", [options_convert_to, options_split])


def options_convert_to(sub) -> None:
    s = sub.add_parser("to", help="write the vocabulary in another format, also one that an installed package adds",
                       description="protege writes one Turtle file with everything, to edit in another tool. obsidian writes "
                       "<articles>/_terms/<id>.md for every term (its names, definition, broader and related terms), which Git ignores and "
                       "termloom never reads; adds Obsidian's personal files to .gitignore; and, when the folder has no Obsidian settings yet, "
                       "writes those that fit termloom.")
    s.add_argument("format", nargs="?", help="turtle, jsonld, shacl, csv, with-import, without-foundation, digest, protege, obsidian, or a "
                   "package's own (default: list them)")
    s.add_argument("-o", "--output", help="the file to write (default: print it; for protege dist/edit/<prefix>.ttl)")
    s.add_argument("--module", action="append", help="for protege: only this module (repeatable)")
    s.set_defaults(func=cmd_convert_to)


def cmd_convert_to(args) -> int:
    from ..api import export_formats, load

    if not args.format:
        tell(args, formats=[*export_formats(), *OTHER_WAYS])
        print("\n".join([*export_formats(), *OTHER_WAYS]))
        return 0
    if args.module and args.format != "protege":
        raise Stop("--module goes with protege only: the other formats have the whole vocabulary.")
    if args.format == "protege":
        from .terms import write_for_protege

        return write_for_protege(args)
    if args.format == "obsidian":
        if args.output:
            raise Stop("obsidian writes in the articles folder, so it takes no --output.")
        return write_for_obsidian(args)
    made = load(args.project).export(args.format)
    data = made.encode("utf-8") if isinstance(made, str) else made
    if args.output:
        tell(args, format=args.format, file=args.output)
        Path(args.output).write_bytes(data)
        print(f"Wrote {args.output}")
    elif args.json:
        if not isinstance(made, str):
            raise Stop(f"{args.format} isn't text, so it doesn't fit in JSON. Give a file with --output.")
        tell(args, format=args.format, content=made)
    else:
        sys.stdout.buffer.write(data)
        sys.stdout.flush()
    return 0


def options_edit(sub) -> None:
    s = sub.add_parser("edit", help="open the editor in your browser; changes are saved to the project's files")
    s.add_argument("term", nargs="?", help="open this term (its id)")
    s.add_argument("--port", type=int, default=8001, help="port on this computer")
    s.add_argument("--no-browser", "--no-open", action="store_true", help="don't open a browser")
    s.set_defaults(func=cmd_edit)


def cmd_edit(args) -> int:
    from ...model.project_data import module_files
    from ..editing import serve

    cfg = config_of(args)
    for path in module_files(cfg):
        path.read_text(encoding="utf-8")  # one that isn't text stops here, with a message; the editor couldn't open
    try:
        serve(cfg, port=args.port, open_browser=not args.no_browser, term=args.term or "")
    except OSError as exc:
        raise Stop(f"Could not start the editor on port {args.port}: {exc}. Try --port.") from exc
    return 0


def options_pages(sub) -> None:
    s = sub.add_parser("pages", help="publish the website or a pull-request preview to the gh-pages branch")
    s.add_argument("action", choices=["publish", "remove", "url", "mode"],
                   help="publish or remove a site, print its address (url), or print the publishing setting (mode)")
    s.add_argument("site", nargs="?", help="folder with the built website (for publish)")
    s.add_argument("--preview", metavar="N", help="pull-request number: work on preview/pr-N instead of the official site")
    s.add_argument("--method", choices=["auto", "api", "git"], default="auto",
                   help="api: signed commits through the GitHub API (default inside GitHub Actions); git: git push")
    s.set_defaults(func=cmd_pages)


def cmd_pages(args) -> int:
    import os

    from ...adapters import github_api
    from ...adapters.github_api import GitHubAPI, GitHubError
    from ...files.config import public_url
    from ...publishing.pages import preview_path, update_pages, update_pages_api

    cfg = config_of(args)
    path = preview_path(args.preview) if args.preview else ""
    if args.action == "mode":
        tell(args, mode=cfg.site_publishing)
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
            raise Stop("Set site.url in ontology.yaml (termloom github setup does this).")
        tell(args, url=f"{base}{path}/" if path else base)
        print(f"{base}{path}/" if path else base)
        return 0
    method = args.method
    if method == "auto":
        method = "api" if os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("GITHUB_TOKEN") else "git"
    if args.action == "publish":
        if not args.site or not Path(args.site).is_dir():
            raise Stop("Give the folder with the built website, e.g. 'termloom ci pages publish _site'.")
        site, message = Path(args.site).resolve(), (f"Preview of pull request #{args.preview}" if args.preview else "Publish website")
    else:
        if not args.preview:
            raise Stop("'pages remove' needs --preview N.")
        site, message = None, f"Remove preview of pull request #{args.preview}"
    if github_api.rehearsal is not None:
        github_api.rehearsal.append(f"{message}, on the gh-pages branch{f' ({path})' if path else ''}")
        return 0
    if method == "api":
        api = GitHubAPI.from_env(cfg)
        server = os.environ.get("GITHUB_SERVER_URL") or cfg.github.web_url
        changed = update_pages_api(api, site, path, message, git_url=f"{server.rstrip('/')}/{api.repo}.git")
    else:
        changed = update_pages(cfg.root, site, path, message)
    tell(args, changed=bool(changed))
    print(("Updated" if changed else "No changes to") + f" the gh-pages branch{f' ({path})' if path else ''}.")
    return 0


def options_release(sub) -> None:
    s = sub.add_parser("release", help="prepare a release (version and release notes), write the release files, "
                                       "or publish them as a GitHub release")
    s.add_argument("action", choices=["prepare", "files", "publish"],
                   help="prepare: set the version and write the release notes; files: write the release files; "
                        "publish: write them and create the GitHub release and tag, unless it exists (in a workflow)")
    s.add_argument("version", nargs="?", help="prepare: the new version, such as 1.2.0")
    s.add_argument("--out", help="files: the folder for the release files (default: dist/release)")
    s.add_argument("--notes", help="files: where to write the release notes (default: next to the folder)")
    s.set_defaults(func=cmd_release)


def cmd_release(args) -> int:
    from ...publishing import release

    cfg = config_of(args)
    if args.action == "prepare":
        if not args.version:
            raise Stop("Give the new version: termloom release prepare 1.2.0" + (f" (now {cfg.version})" if cfg.version else ""))
        try:
            done = release.prepare(cfg, args.version, dry_run=args.dry_run)
        except (release.ReleaseError, RuntimeError) as exc:
            raise Stop(str(exc)) from exc
        tell(args, version=done.version, previous=done.previous or None, notes=done.notes, files=[str(f.relative_to(cfg.root)) for f in done.files])
        print(f"Version {done.version}" + (f" (was {done.previous})" if done.previous else "") + ". Release notes:\n")
        print(done.notes)
        if args.dry_run:
            print("Would change " + " and ".join(str(f.relative_to(cfg.root)) for f in done.files) + " (nothing written: --dry-run).")
            return 0
        print("Changed " + " and ".join(str(f.relative_to(cfg.root)) for f in done.files) + ". Edit the notes if you like, "
              f"then open a pull request. When it is merged, the Release workflow creates {done.tag} with the release files.")
        return 0
    from ...files.project import load_project

    if not cfg.version:
        raise Stop("No version yet: run 'termloom release prepare 1.0.0' first.")
    project = load_project(cfg)
    if project.errors:
        raise Stop("Some files can't be read; run 'termloom check'.")
    tag = tag_name(cfg, cfg.version)
    out = Path(args.out).resolve() if args.out else cfg.root / "dist" / "release"
    if args.dry_run:
        tell(args, tag=tag, folder=str(out))
        print(f"Would write the release files of {cfg.version} to {out}" + (f", and make the release {tag} on GitHub unless it is there" if args.action == "publish" else "")
              + " (nothing done: --dry-run).")
        return 0
    files = release.write_files(project, out)
    notes_path = Path(args.notes).resolve() if args.notes else out.parent / "release-notes.md"
    notes_path.write_text(release.section(cfg, cfg.version) or f"Version {cfg.version}.\n", encoding="utf-8")
    tell(args, tag=tag, files=[str(f) for f in (*files, notes_path)])
    for f in files:
        print(f"Wrote {f}")
    print(f"Wrote {notes_path}")
    if args.action == "publish":
        from ...adapters.github_api import GitHubAPI

        made = release.publish(cfg, GitHubAPI.from_env(cfg), files, notes_path.read_text(encoding="utf-8"), os.environ.get("GITHUB_SHA", ""))
        tell(args, url=made["html_url"] if made else None)
        print(f"Released {tag}: {made['html_url']}" if made else f"{tag} was released already; nothing to do.")
    else:
        print(f"Tag: {tag}")
    return 0


def write_for_obsidian(args) -> int:
    from ...files.project import load_project
    from ...publishing.vault import CARDS, make_vault

    cfg = config_of(args)
    try:
        r = make_vault(cfg, load_project(cfg))
    except ValueError as exc:
        raise Stop(str(exc)) from exc
    tell(args, format="obsidian", folder=str(r.folder), cards=r.written + r.unchanged)
    rel = r.folder.relative_to(cfg.root).as_posix()
    total = r.written + r.unchanged
    print(f"{total} term cards in {rel}/{CARDS}/ ({r.written} written, {r.unchanged} as they were"
          + (f", {len(r.removed)} of terms that are gone removed" if r.removed else "") + ").")
    if r.gitignore:
        print("Added to .gitignore: " + ", ".join(r.gitignore))
    if r.settings:
        print(f"Wrote Obsidian's settings for termloom to {r.settings.relative_to(cfg.root).as_posix()}: wikilinks, new "
              "pictures in assets/ next to the article, properties shown.")
    print(f"Open the folder {rel}/ as a vault in Obsidian. Run termloom convert to obsidian again after the terms change.")
    return 0
