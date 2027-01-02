"""Another web address for the vocabulary (`termloom refactor address`, and the editor's Change the web address…).

Many vocabularies start at an address that was only a guess. Until the first release nobody else uses it, so it can change:
in ontology.yaml, and in every file of the project that says it, such as the terms, the SHACL rules, example data, queries,
saved views and articles. After a release it stays (files/released.py): then the old address should send people on to the new one.

What belongs to others is changed here only as far as their copy is in the project, such as the pinned bindings of a data
source; `elsewhere` says what they have to do themselves."""

from __future__ import annotations

import os
import re
import subprocess
from dataclasses import dataclass, field

from ..files.config import CACHE_DIR, CONFIG_FILE, Config, ConfigError, iri_problem, load_config

SKIPPED = {".git", ".termloom", "dist", "node_modules", ".venv", "__pycache__"}
#: Settings that hold a web address which isn't the start of identifiers.
_OTHER = re.compile(r"^\s*(?:-\s*)?(?:url|endpoint|source|api)\s*:")
_PREFIX = re.compile(r"[A-Za-z][\w-]*")


class AddressError(Exception):
    """Why the address can't change, in words."""


@dataclass
class NewAddress:
    old: str
    new: str
    old_prefix: str
    prefix: str
    changes: dict[str, str] = field(default_factory=dict)  # path -> new text
    elsewhere: list[str] = field(default_factory=list)  # what has to be done in other places, in sentences


def project_files(config: Config) -> list[str]:
    """The project's own files, relative to it: those Git has or would take, or all when there is no Git."""
    root = config.root.resolve()
    try:
        r = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd=root, capture_output=True)
        names = [os.fsdecode(n) for n in r.stdout.split(b"\0") if n] if r.returncode == 0 else []
    except FileNotFoundError:
        names = []
    if not names:
        for folder, inside, found in os.walk(root):
            inside[:] = [d for d in inside if d not in SKIPPED]
            names += [os.path.relpath(os.path.join(folder, n), root).replace(os.sep, "/") for n in found]
    return sorted({n for n in names if not SKIPPED & set(n.split("/")[:-1]) and not n.startswith(CACHE_DIR)})


def _spaces(old: Config, new: Config) -> dict[str, str]:
    """Each start of identifiers, with what it becomes."""
    return {a: b for a, b in zip(old.namespaces, new.namespaces, strict=True) if a != b}


def _replacer(old: Config, new: Config):
    spaces = _spaces(old, new)
    # The address alone may also be written without its last sign: the ontology itself, or in a sentence.
    bare = {a[:-1]: b[:-1] for a, b in spaces.items()}
    pattern = re.compile("|".join([*(re.escape(a) for a in sorted(spaces, key=len, reverse=True)),
                                   *(re.escape(a) + r"(?![\w/#-]|\.\w)" for a in sorted(bare, key=len, reverse=True))]))
    site = old.site_url.rstrip("/") + "/" if old.site_url else ""
    page = re.compile(r"[^\s\"'<>)\]]*\.html\b")  # the website's pages stay where they are
    names = {a: b for a, b in ((old.prefix, new.prefix), (old.ontology_prefix, new.ontology_prefix), (old.individuals_prefix, new.individuals_prefix))
             if a != b}
    # Not in a web address; but after the / of a path in a query, as in acmeo:partOf/acmeo:owner.
    short = re.compile(r"https?://[^\s<>\"']+|(?<![\w:#.@-])(" + "|".join(re.escape(a) for a in sorted(names, key=len, reverse=True)) + r"):(?=[A-Za-z0-9_]|\s*<)") if names else None

    def swap(text: str) -> str:
        def one(m) -> str:
            if site and m[0].startswith(site) and page.match(text, m.end()):
                return m[0]
            return spaces.get(m[0]) or bare[m[0]]

        text = pattern.sub(one, text) if spaces else text
        return short.sub(lambda m: names[m[1]] + ":" if m[1] else m[0], text) if short else text

    return swap


def _settings(config: Config, text: str, base: str, prefix: str) -> str:
    """ontology.yaml with the new address and prefix, and the addresses below the old one along with it."""
    lines = []
    for line in text.split("\n"):
        if line.startswith("prefix:"):
            line = re.sub(r"^(prefix:\s*)(\"[^\"]*\"|'[^']*'|[^\s#]+)", lambda m: m[1] + prefix, line)
        elif not _OTHER.match(line):
            line = line.replace(config.base_iri, base)
        lines.append(line)
    return "\n".join(lines)


def refusal(config: Config) -> str:
    """Why the address is permanent, or "" while it can still change."""
    from ..files.released import release_tags, released

    if released(config) == []:
        return ""
    advice = (f"Keep {config.base_iri}. If you need another address, for instance because the name of your organization changed, have the old "
              "address send people on to the new one, such as with https://w3id.org.")
    if config.published_before and not config.version and not release_tags(config):
        return f"Others could use this vocabulary before it came into termloom (published_before in {CONFIG_FILE}), so its web address is permanent. {advice}"
    return f"The vocabulary has a release, so others may use its identifiers, and its web address is permanent. {advice}"


def change_address(config: Config, base: str, prefix: str = "") -> NewAddress:
    """What another `base` address, and perhaps another `prefix`, changes. Nothing is written."""
    from ..files.external import files as external_files
    from ..files.fmt import format_text

    base, prefix = base.strip(), prefix.strip() or config.prefix
    if why := refusal(config):
        raise AddressError(why)
    if why := iri_problem(base):
        raise AddressError(f"The new address {why}.")
    if not _PREFIX.fullmatch(prefix):
        raise AddressError(f"The prefix '{prefix}' must be a letter, then letters, digits, - or _.")
    if (base, prefix) == (config.base_iri, config.prefix):
        raise AddressError("That is its address already.")
    taken = {k: v for k, v in config.all_prefixes().items() if v not in config.namespaces}
    if base in taken.values():
        raise AddressError(f"{base} is the address of another vocabulary that this project uses.")
    before = (config.root / CONFIG_FILE).read_text(encoding="utf-8")
    after = _settings(config, before, base, prefix)
    try:
        new = load_config(config.root, after)
    except ConfigError as e:
        raise AddressError(f"{CONFIG_FILE} can't be changed: {e}") from e
    if clash := next((p for p in (new.prefix, new.ontology_prefix, new.individuals_prefix) if p in taken), ""):
        raise AddressError(f"The prefix '{clash}' is in use for {taken[clash]}.")
    if (new.base_iri, new.prefix) != (base, prefix):
        raise AddressError(f"termloom can't find base_iri or prefix in {CONFIG_FILE} as it usually writes them. Write each on a line of its own, then try again.")

    out = NewAddress(config.base_iri, base, config.prefix, prefix, {CONFIG_FILE: after})
    swap, outside = _replacer(config, new), set(external_files(config))
    for name in project_files(config):
        path = config.root / name
        if name == CONFIG_FILE or path.resolve() in outside or path.is_symlink() or not path.is_file():
            continue
        try:
            text = path.read_bytes().decode("utf-8")
        except UnicodeDecodeError:  # a picture
            continue
        changed = swap(text)
        if changed == text:
            continue
        if name.endswith(".ttl"):  # its order may follow the identifiers
            try:
                changed = format_text(new, changed) if format_text(config, text) == text else changed
            except Exception:  # noqa: BLE001 (termloom check reports files it can't read)
                pass
        elif re.fullmatch(r"guide/[^/]+\.json", name):
            from ..model.guidefile import GuideFileError, check, dumps

            try:
                changed = dumps(check(changed))
            except GuideFileError:
                pass
        out.changes[name] = changed
    out.elsewhere = _elsewhere(config, new, out.changes)
    return out


def _elsewhere(config: Config, new: Config, changes: dict[str, str]) -> list[str]:
    from ..model.data import file_of

    out = []
    for source in config.data:
        path = file_of(config, source)
        if path.resolve().is_relative_to(config.root.resolve()) and path.resolve().relative_to(config.root.resolve()).as_posix() in changes:
            out.append(f"The data source {source.name} uses the old address in its own project. Its team changes it there; until then, `termloom data pull` brings the old address back.")
    if "feedback-bot/wrangler.toml" in changes:
        out.append("The feedback bot has the address in its settings. If yours is running, deploy it again (feedback-bot/README.md).")
    site = config.site_url.rstrip("/") + "/" if config.site_url else ""
    if site and config.base_iri.startswith(site) and not new.base_iri.startswith(site):
        out.append(f"The identifiers opened in a browser because they were below the website, {site}. The new ones don't, until the new address sends people on to it.")
    elif site:
        out.append("If a redirect sends people from the old address to the website, such as at https://w3id.org, it needs the new address too.")
    return out


def write(config: Config, found: NewAddress) -> None:
    """Write it: all files, or none when one can't be written."""
    done: list[tuple] = []
    try:
        for name, text in found.changes.items():
            path = config.root / name
            before = path.read_bytes()
            done.append((path, before))
            path.write_bytes(text.encode("utf-8"))
    except OSError:
        for path, before in done:
            path.write_bytes(before)
        raise
