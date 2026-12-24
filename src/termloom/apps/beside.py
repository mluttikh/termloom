"""The editors of the data that uses this vocabulary, when they run beside this one on the same computer.

`termloom edit` serves the digest of the files as they are now at api/digest.json, where the website has it, and
another project's editor serves its binding manifest at bindings.json, where its website has that. Each answer says
in a Link-Template header (RFC 9652) how to open something in its editor, or to start something new there, with the
link relations edit-form and create-form (RFC 6861):

    Link-Template: "/#/at/{place}"; rel="edit-form"

So neither tool has to know the other's addresses. An editor on a website can't send a header: there the files say it,
in `links` (digest.py, data.py). An editor that runs here goes before the one on the website. The variables of this
editor's own: `iri` (any entity), and for a new term `name`, `definition`, `request` (SOURCE/ID, which the term then
answers) and `near` (an entity whose module it belongs in).

An editor of data is looked for at varda's usual address. ontology.local.yaml, which isn't in Git, names another
one, or says not to look:

    data:
      logistics-mart: http://127.0.0.1:9000/
      finance-mart: false

Only addresses on this computer count: the file could come with somebody else's project.
"""

from __future__ import annotations

import json
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from typing import TYPE_CHECKING
from urllib.parse import urljoin, urlsplit

import yaml

from ..files.config import ConfigError
from ..publishing.digest import LINKS

if TYPE_CHECKING:
    from ..files.config import Config

LOCAL_FILE = "ontology.local.yaml"
USUAL = "http://127.0.0.1:8765/"  # varda edit
HERE = {"127.0.0.1", "localhost", "::1"}
TIMEOUT = 3
LARGEST = 50_000_000  # bytes; more isn't a manifest

#: What this editor offers others: the header of api/digest.json.
OFFERS = ", ".join(f'"/{template}"; rel="{relation}"' for relation, template in LINKS.items())

_LINK = re.compile(r'"((?:[^"\\]|\\.)*)"((?:\s*;\s*[a-z*][a-z0-9_.*-]*(?:="(?:[^"\\]|\\.)*")?)*)')


class _Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None  # an editor on this computer doesn't send anybody elsewhere


# Without a proxy: a company's proxy can't reach this computer's own addresses.
_open = urllib.request.build_opener(urllib.request.ProxyHandler({}), _Stay).open


def addresses(config: Config) -> dict[str, str]:
    """Where to look for the editor of each data source that has one; ConfigError when the local file is wrong."""
    path = config.root / LOCAL_FILE
    said: object = None
    if path.is_file():
        try:
            raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        except (yaml.YAMLError, UnicodeDecodeError) as exc:
            raise ConfigError(f"{LOCAL_FILE} can't be read: {exc}") from exc
        said = raw.get("data") if isinstance(raw, dict) else raw
    if said is not None and not isinstance(said, dict):
        raise ConfigError(f"{LOCAL_FILE}: 'data' lists the data sources, each with the address of its editor.")
    said = said or {}
    known = {s.name for s in config.data}
    for name in said:
        if name not in known:
            raise ConfigError(f"{LOCAL_FILE}: there is no data source '{name}' in ontology.yaml.")
    out = {}
    for source in config.data:
        at = said.get(source.name, "" if source.dbt else USUAL)  # dbt has no editor of its own
        if at in (False, None, ""):
            continue
        parts = urlsplit(str(at))
        if parts.scheme != "http" or parts.hostname not in HERE:
            raise ConfigError(f"{LOCAL_FILE}: the editor of '{source.name}' needs an address on this computer, such as {USUAL}")
        out[source.name] = str(at).rstrip("/") + "/"
    return out


def offers(header: str, address: str) -> dict[str, str]:
    """The templates in a Link-Template header, by link relation; only those of the editor itself."""
    out: dict[str, str] = {}
    for target, rest in _LINK.findall(header):
        rel = re.search(r';\s*rel="([^"]*)"', rest)
        full = urljoin(address, target)
        if rel and full.startswith(urljoin(address, "/")):
            for one in rel[1].split():
                out.setdefault(one, full)
    return out


def ask(address: str) -> tuple[str, dict[str, str]] | None:
    """The data source that the editor at this address has open and what it offers, or None when none answers."""
    try:
        with _open(address + "bindings.json", timeout=TIMEOUT) as answer:
            said = json.loads(answer.read(LARGEST))
            links = offers(", ".join(answer.headers.get_all("Link-Template") or []), address)
        return str(said["source"]["name"]), links
    except (OSError, ValueError, KeyError, TypeError):  # not running, or something else is there
        return None


def running(where: dict[str, str]) -> dict[str, dict[str, str]]:
    """The editors that run now: by data source, {"open": the template to open a table or column}."""
    places = sorted(set(where.values()))
    if not places:
        return {}
    with ThreadPoolExecutor(max_workers=min(8, len(places))) as pool:
        found = dict(zip(places, pool.map(ask, places), strict=True))
    out = {}
    for name, at in where.items():
        there = found[at]
        if there and there[0] == name and "edit-form" in there[1]:
            out[name] = {"open": there[1]["edit-form"]}
    return out
