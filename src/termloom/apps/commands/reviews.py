"""Commands for feedback, reviews and approvals, most of them run by the workflows on GitHub."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from . import config_of, group


def options_propose(sub) -> None:
    s = sub.add_parser("propose", help="send your changes to GitHub for review: a branch, a commit and a pull request",
                       description="Does the same as Propose in the editor. It shows what would go along, and asks first. The main branch stays as it is, "
                                   "and other files stay out. On the branch of a proposal that is still open, the changes are added to it. "
                                   "A project that isn't on GitHub gets a version in Git instead.")
    s.add_argument("--title", help="what you changed, in a few words (default: made from the changes)")
    s.add_argument("--why", default="", help="why: sources, examples or discussions help the reviewers")
    s.add_argument("--accepted", action="store_true", help="after your proposal was accepted: get the accepted version, with what others changed")
    s.add_argument("--dry-run", action="store_true", help="only show what would go along")
    s.add_argument("--yes", action="store_true", help="don't ask")
    s.set_defaults(func=cmd_propose)


def cmd_propose(args) -> int:
    from ...adapters.github_api import login
    from ...changes.diff import compute_changes
    from ...files.project import config_at_revision, load_project, load_project_at_revision
    from ...services import versions
    from ..editing import LocalEditor

    cfg = config_of(args)
    files = [c["path"] for c in LocalEditor(cfg).changes()]
    api = login(cfg) if cfg.github.enabled else None
    try:
        now = versions.look(cfg, files, api)
        pull = now.pull
        if pull:
            print(f"{ {'open': 'In review', 'merged': 'Accepted', 'closed': 'Closed without being accepted'}[pull['state']] }: "
                  f"{pull['title']} (#{pull['number']})  {pull['url']}")
        if now.why:
            print(now.why + (f"\nRun: {now.help}" if now.help else ""), file=sys.stderr)
            return 1
        if args.accepted:
            if not pull or pull["state"] == "open":
                print("There is no finished proposal to go on from.", file=sys.stderr)
                return 1
            if args.dry_run:
                print(f"Would go to the branch {cfg.github.branch}, as it is on GitHub (nothing done: --dry-run).")
                return 0
            versions.go_on(cfg, files, api, now.seen)
            print("You have the accepted version.")
            return 0
        if not files and not now.also and not now.earlier_count:
            print("Nothing changed since the last version in Git." + (" Get the accepted version with: termloom propose --accepted"
                                                                       if pull and pull["state"] == "merged" else ""))
            return 0

        # In words, against the last version in Git; the title of what couldn't be sent the first time is kept.
        base = load_project_at_revision(config_at_revision(cfg, "HEAD"), "HEAD")
        changes = compute_changes(base, load_project(cfg)) if files else []
        in_words = [f"- {({'added': 'New', 'removed': 'Deleted'}).get(c.kind, 'Changed')}: {c.title}"
                    + (f" ({', '.join(dict.fromkeys(f.name for f in c.fields))})" if c.fields else "") for c in changes]
        told = {c.curie for c in changes}
        title = args.title or (now.title if not files else "") or _title_of(changes)
        for line in in_words:
            print(line.replace("**", "").replace("`", ""))
        if files and not told:
            print("\n".join(f"- {f}" for f in files))
        if now.also:
            print(f"Goes along: {', '.join(now.also)}.")
        if now.earlier_count:
            print(f"Goes along: {now.earlier_count} version{'' if now.earlier_count == 1 else 's'} in Git that GitHub doesn't have yet ({'; '.join(now.earlier)}).")
        if now.other_count:
            print(f"Stays out: {now.other_count} other changed file{'' if now.other_count == 1 else 's'} ({', '.join(now.others)}).")
        adding = pull is not None and pull["state"] == "open"
        where = (f"a version in Git on this computer, on the branch {now.branch}" if now.kind == "version" else
                 f"proposal #{pull['number']}" if adding and pull else
                 f"a pull request on {now.repo}" + (f", as @{now.login}" if now.login else ""))
        print(f"\nTitle: {title}\nGoes to: {where}.")
        if args.dry_run:
            print("Nothing done: --dry-run.")
            return 0
        if not args.yes:
            if not sys.stdin.isatty():
                print("Nothing done. In a script, add --yes.", file=sys.stderr)
                return 1
            if input("Go on? [y/N] ").strip().lower() not in ("y", "yes"):
                print("Nothing done.")
                return 1
        if now.kind == "version":
            done = versions.save(cfg, files, now.seen, title, args.why)
            print(f"Saved as version {done['version']}.")
            return 0
        why = args.why or (now.body if not files else "")
        text = "\n\n".join(x for x in (why.strip(), "\n".join(in_words), "_Made with termloom propose. The checks and a preview website follow in a few minutes._") if x)
        done = versions.propose(cfg, files, api, now.seen, title, why, text)
    except versions.VersionError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    print(f"{'Added to' if adding else 'Proposed:'} #{done['pull']['number']}  {done['pull']['url']}")
    return 0


def _title_of(changes) -> str:
    names = [c.label for c in changes]
    if not names:
        return "Changes to the vocabulary"
    first = {"added": "Add", "removed": "Delete"}.get(changes[0].kind, "Change") if len({c.kind for c in changes}) == 1 else "Change"
    return f"{first} {', '.join(names[:3])}" + (f" and {len(names) - 3} more" if len(names) > 3 else "")


def options_route(sub) -> None:
    s = sub.add_parser("route", help="is a change minor or major, and whose approval does it need (module stewards)")
    s.add_argument("--base", required=True, help="the revision to compare with, e.g. origin/main")
    s.add_argument("--head", help="Git revision (default: working tree)")
    s.add_argument("--format", default="text", choices=["text", "json"], help="text for people, json for tools")
    s.add_argument("--pr", help="the pull request's number (needs GITHUB_TOKEN)")
    s.add_argument("--label", action="store_true", help="label the pull request 'minor change' or 'major change'")
    s.add_argument("--check", action="store_true", help="fail while a major change waits for a steward's approval")
    s.set_defaults(func=cmd_route)


def event_author() -> str:
    """In a workflow for a pull request: who opened it; "" elsewhere."""
    import json
    import os

    try:
        event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
        return event["pull_request"]["user"]["login"]
    except (KeyError, TypeError, OSError, ValueError):
        return ""


def route_of(cfg, base, head, changes, base_rev: str, head_rev: str | None):
    from ...changes.routing import route
    from ...files.project import changed_paths, text_at_revision

    return route(base, head, changes, changed_paths(cfg, base_rev, head_rev),
                 text_at_revision(cfg, base_rev, "ontology.yaml"), text_at_revision(cfg, head_rev, "ontology.yaml"))


def cmd_route(args) -> int:
    """Minor or major, and whose approval a major change needs; with --pr, label the pull request, and
    with --check, fail while a steward's approval is missing (the required check 'Steward approval'), unless
    review.steward_approval is "advisory"."""
    import json

    from ...adapters.github_api import GitHubAPI, GitHubError
    from ...changes.diff import compute_changes
    from ...changes.routing import MAJOR, approval, render_route, set_label
    from ...files.project import config_at_revision, load_project, load_project_at_revision

    cfg = config_of(args)
    try:
        # Who approves is what the base says: a proposal can't change the rules it is judged by.
        rules = config_at_revision(cfg, args.base)
        base = load_project_at_revision(rules, args.base)
        head = load_project_at_revision(cfg, args.head) if args.head else load_project(cfg)
        r = route_of(cfg, base, head, compute_changes(base, head), args.base, args.head)
    except RuntimeError as exc:
        print(f"Error: can't compare with Git: {exc}", file=sys.stderr)
        return 2
    if args.format == "json":
        print(json.dumps(r.to_dict(rules), indent=2, ensure_ascii=False))
    else:
        print(render_route(rules, r, event_author()).rstrip())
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
        if rules.review.steward_approval == "advisory":
            print("The check passes all the same: review.steward_approval is 'advisory' in ontology.yaml.")
            return 0
        return 1
    if found and found.own:
        print("\n" + "\n".join(f"{n.why}: nobody else has to approve that (review.steward_approval is 'others' in "
                               "ontology.yaml)." for n in found.own))
    if found and found.needed:
        print(f"\nApproved by everyone it needs: {'; '.join(n.what for n in found.needed)}.")
    elif args.check and r.level == MAJOR and not (found and found.own):
        print("\nNo module it touches has a steward, so nobody in particular has to approve it: the repository's own "
              "rules decide.")
    return 0


def options_github(sub) -> None:
    from .project import options_setup_github

    group(sub, "github", "set up GitHub for the project, and see what waits there",
          [options_setup_github, options_codeowners, options_review, options_waiting])


def options_ci(sub) -> None:
    from .assistants import options_accept
    from .website import options_pages

    group(sub, "ci", "what the workflows on GitHub run", [options_route, options_pages, options_comment, options_notify, options_triage, options_accept])


def options_waiting(sub) -> None:
    s = sub.add_parser("waiting", help="open suggestions and pull requests, by how long they have waited for a decision; "
                       "--escalate asks the steward, then review.escalate_to")
    s.add_argument("--format", default="text", choices=["text", "markdown", "json"], help="text, markdown or json")
    s.add_argument("--escalate", action="store_true", help="comment on what waited too long, once per step (needs "
                   "GITHUB_TOKEN with issues and pull requests: write)")
    s.add_argument("--today", help="count up to this date instead of today (YYYY-MM-DD)")
    s.set_defaults(func=cmd_waiting)


def cmd_waiting(args) -> int:
    """Open suggestions and pull requests, longest waiting first; with --escalate, ask who is next."""
    import json
    from datetime import date

    from ...adapters.github_api import GitHubAPI, GitHubError, login
    from ...services.waiting import escalate, render, waiting

    cfg = config_of(args)
    try:
        today = date.fromisoformat(args.today) if args.today else None
    except ValueError:
        print(f"Error: --today must be a date like 2026-12-07, not '{args.today}'.", file=sys.stderr)
        return 2
    try:
        # On your own computer the GitHub CLI's login will do; without one, from_env says what is missing.
        token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
        api = (login(cfg) if cfg.github.enabled and not token else None) or GitHubAPI.from_env(cfg)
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


def options_codeowners(sub) -> None:
    s = sub.add_parser("owners", help="write .github/CODEOWNERS from the modules' stewards")
    s.add_argument("--check", action="store_true", help="only say whether it is current (exit 1 if not)")
    s.set_defaults(func=cmd_codeowners)


def cmd_codeowners(args) -> int:
    """Write .github/CODEOWNERS from the modules' stewards (--check: say whether it is current)."""
    from ...changes.routing import CODEOWNERS, SIGN, codeowners

    cfg = config_of(args)
    path = cfg.root / CODEOWNERS
    has_stewards = any(m.steward for m in cfg.modules)
    current = path.read_text(encoding="utf-8") if path.is_file() else ""
    want = codeowners(cfg, current)
    if args.check:
        if current == want or (not has_stewards and SIGN not in current):
            print(f"{CODEOWNERS} is current.")
            return 0
        print(f"{CODEOWNERS} doesn't match the stewards in ontology.yaml: run 'termloom github owners'.", file=sys.stderr)
        return 1
    if not has_stewards:
        print("No module has a steward (modules[].steward in ontology.yaml): nothing to write.")
        return 0
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(want, encoding="utf-8")
    print(f"Wrote {CODEOWNERS}: " + ", ".join(f"{m.id} \u2192 {m.steward}" for m in cfg.modules if m.steward))
    return 0


def options_review(sub) -> None:
    s = sub.add_parser(
        "reviews", help="review campaigns: list them, or open/update/close their tracking issues on GitHub",
        description="A review campaign asks people to review a set of terms by a deadline. Define one as "
                    "reviews/<name>.yaml with title, description, deadline (YYYY-MM-DD), reviewers (optional) and "
                    "terms (module, status and/or ids). 'sync' opens the tracking issue, which mentions the "
                    "reviewers and shows the progress; after the deadline it closes it. The review-campaigns "
                    "workflow runs 'sync' for you.")
    s.add_argument("action", choices=["list", "sync"], help="list the campaigns, or update their tracking issues")
    s.add_argument("names", nargs="*", help="campaigns to sync (default: all)")
    s.set_defaults(func=cmd_review)


def cmd_review(args) -> int:
    from ...files.project import load_project
    from ...model.campaigns import load_campaigns
    from ...services.reviews import sync_campaign

    cfg = config_of(args)
    project = load_project(cfg)
    campaigns, problems = load_campaigns(project)
    for p in problems:
        print(f"Problem in {p.file}: {p.message}", file=sys.stderr)
    if args.action == "list":
        if not campaigns:
            print("No review campaigns. Add one as reviews/<name>.yaml; see 'termloom github reviews --help'.")
        for c in campaigns:
            state = "active" if c.active() else "ended"
            until = f", until {c.deadline}" if c.deadline else ""
            print(f"{c.id}: {c.title} ({len(c.terms)} terms, {state}{until})")
        return 1 if problems else 0

    from ...adapters.github_api import GitHubAPI, GitHubError, login
    from ...files.config import public_url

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


def options_triage(sub) -> None:
    s = sub.add_parser("triage", help="find the term and steward for a feedback issue body")
    s.add_argument("file", help="file with the issue's text")
    s.add_argument("--title", help="issue title; used when the body names no term")
    s.add_argument("--apply", metavar="ISSUE", help="label, assign and acknowledge this issue on GitHub")
    s.add_argument("--github-output", action="store_true", help="print the result as GitHub Actions step outputs")
    s.set_defaults(func=cmd_triage)


def cmd_triage(args) -> int:
    from ...files.project import load_project
    from ...services.triage import apply_triage, triage

    cfg = config_of(args)
    body = Path(args.file).read_text(encoding="utf-8")
    project = load_project(cfg)
    result = triage(project, body, title=args.title or "")
    if args.apply:
        from ...adapters.github_api import GitHubAPI, GitHubError
        from ...files.config import public_url
        from ...services.reviews import apply_verdict

        try:
            api = GitHubAPI.from_env(cfg)
            done = apply_verdict(api, project, args.apply, body, public_url(cfg))
            if done is not None:  # a verdict in a review campaign
                print("\n".join(done))
                return 0
            if not result.found:
                print("No known term found; nothing to do.")
                return 0
            from ...services.suggestions import accept_hint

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


def options_comment(sub) -> None:
    s = sub.add_parser("comment", help="create or update a bot comment on an issue or pull request")
    s.add_argument("number", help="issue or pull-request number")
    s.add_argument("--marker", required=True, help="name of the comment, e.g. checks or preview")
    s.add_argument("--body-file", required=True, help="file with the comment's text (Markdown)")
    s.set_defaults(func=cmd_comment)


def cmd_comment(args) -> int:
    from ...adapters.github_api import GitHubAPI, GitHubError, upsert_comment

    cfg = config_of(args)
    body = Path(args.body_file).read_text(encoding="utf-8")
    try:
        print(upsert_comment(GitHubAPI.from_env(cfg), args.number, args.marker, body), "comment")
    except GitHubError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    return 0


def options_notify(sub) -> None:
    s = sub.add_parser("notify", help="tell the sender of website feedback about a reply or the closing, by email "
                       "through the feedback bot (used by the notify-senders workflow)")
    s.add_argument("--event", help="the GitHub event as JSON (default: $GITHUB_EVENT_PATH)")
    s.add_argument("--event-name", help="issue_comment or issues (default: $GITHUB_EVENT_NAME)")
    s.set_defaults(func=cmd_notify)


def cmd_notify(args) -> int:
    import json
    import os
    import urllib.error

    from ...services.notify import notification, send

    cfg = config_of(args)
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
