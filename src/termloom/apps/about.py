"""Of every command: whether it changes something, and examples of its use. The help and the documentation's reference show the examples."""

from __future__ import annotations

from dataclasses import dataclass

READS = "reads"  # changes nothing
OUTPUT = "output"  # writes only what you ask it to make: a website, a file to give to somebody
WRITES = "writes"  # changes the project's files
GITHUB = "github"  # changes something on GitHub, and perhaps files
OWN = "own"  # changes more than files (branches, a new folder), and has a --dry-run of its own
SERVES = "serves"  # runs until you stop it


@dataclass(frozen=True)
class About:
    does: str
    examples: tuple[str, ...]
    previews: bool = False  # says itself what it would do, in more words than the names of the files


def _(does: str, *examples: str, previews: bool = False) -> About:
    return About(does, examples, previews)


ABOUT = {
    "edit": _(SERVES, "termloom edit", "termloom edit euro-pallet"),
    "find": _(READS, "termloom find pallet", "termloom find lorry --kind term --status approved"),
    "show": _(READS, "termloom show Pallet", "termloom show acmeo:Truck"),
    "add term": _(WRITES, 'termloom add term "Euro pallet" --broader Pallet --definition "A pallet of 1200 by 800 mm."',
                  'termloom add term "Reefer" --module shipping --other-name "Refrigerated container"'),
    "add class": _(WRITES, "termloom add class --term pallet", 'termloom add class Truck --module fleet --subclass-of Vehicle --rule "hasDriver exactly 1 Person"'),
    "add property": _(WRITES, 'termloom add property "has driver" --module fleet --domain Truck --range Person',
                      'termloom add property "max speed" --module fleet --domain Vehicle --range "whole number"'),
    "add individual": _(WRITES, 'termloom add individual "Road transport" --module shipping --type "Transport mode"'),
    "add module": _(WRITES, 'termloom add module warehousing --title "Warehousing" --steward @ann'),
    "set": _(WRITES, "termloom set Pallet --status approved", 'termloom set Pallet --add other-name Skid --definition "A flat structure that carries goods."',
             "termloom set shipping --layout by-letter", previews=True),
    "rename": _(WRITES, "termloom rename pallet load-pallet --dry-run", previews=True),
    "check": _(WRITES, "termloom check", "termloom check --fix", "termloom check --full", previews=True),
    "guide": _(READS, "termloom guide", "termloom guide shipping --all", "termloom guide --ai --minimum 80"),
    "explain": _(READS, "termloom explain domain", "termloom explain restates-definition"),
    "diff": _(READS, "termloom diff --base origin/main"),
    "propose": _(OWN, 'termloom propose --why "Our carriers call it a platform."', "termloom propose --accepted"),
    "build": _(OUTPUT, "termloom build", "termloom build --out /tmp/site"),
    "serve": _(SERVES, "termloom serve", "termloom serve --port 8080 --no-browser"),
    "release": _(OWN, "termloom release prepare 1.2.0", "termloom release files"),
    "init": _(OWN, "termloom init", 'termloom init acme --title "Acme vocabulary" --base-iri https://data.example.com/def/',
              "termloom init freight --from freight.ttl"),
    "doctor": _(READS, "termloom doctor"),
    "upgrade": _(OWN, "termloom upgrade", "termloom upgrade --dry-run"),
    "completion": _(OUTPUT, "termloom completion", "termloom completion zsh"),
    "sheet export": _(OUTPUT, "termloom sheet export --module shipping", "termloom sheet export -o words.csv"),
    "sheet import": _(WRITES, "termloom sheet import words.xlsx --dry-run", "termloom sheet import glossary.csv --module shipping --new-only", previews=True),
    "sheet fill": _(WRITES, "termloom sheet fill shipment-by-mode rows.csv", previews=True),
    "external add": _(WRITES, "termloom external add schema",
                      "termloom external add gist.ttl --prefix gist --namespace https://w3id.org/semanticarts/ns/ontology/gist/", previews=True),
    "external update": _(WRITES, "termloom external update schema --dry-run", previews=True),
    "external remove": _(WRITES, "termloom external remove schema", previews=True),
    "external list": _(READS, "termloom external list"),
    "external foundation": _(WRITES, "termloom external foundation", "termloom external foundation cco"),
    "source collect": _(WRITES, "termloom source collect --dry-run", "termloom source collect --all", previews=True),
    "source check": _(WRITES, "termloom source check", "termloom source check --titles"),
    "source import": _(WRITES, "termloom source import references.bib --dry-run", previews=True),
    "data": _(WRITES, "termloom data pull", "termloom data requests", "termloom data answer logistics-mart/StockLevel pallet"),
    "convert to": _(WRITES, "termloom convert to", "termloom convert to turtle -o acme.ttl", "termloom convert to protege"),
    "convert from": _(WRITES, "termloom convert from dist/edit/acme.ttl --dry-run", previews=True),
    "github setup": _(GITHUB, "termloom github setup"),
    "github owners": _(WRITES, "termloom github owners", "termloom github owners --check"),
    "github reviews": _(GITHUB, "termloom github reviews list", "termloom github reviews sync"),
    "github waiting": _(GITHUB, "termloom github waiting", "termloom github waiting --escalate --dry-run"),
    "refactor address": _(WRITES, "termloom refactor address https://w3id.org/acme/def/ --dry-run", "termloom refactor address https://w3id.org/acme/def/ --prefix acme",
                          previews=True),
    "refactor move": _(WRITES, 'termloom refactor move pallet "Euro pallet" --to warehousing --dry-run', "termloom refactor move shipping-unit --to warehousing --narrower",
                       previews=True),
    "refactor module": _(WRITES, "termloom refactor module warehousing storage --title Storage --dry-run", "termloom refactor module shipping --title Transport", previews=True),
    "refactor join": _(WRITES, "termloom refactor join warehousing shipping --dry-run", previews=True),
    "refactor remove": _(WRITES, "termloom refactor remove returns --dry-run", previews=True),
    "ai serve": _(SERVES, "claude mcp add termloom -- termloom -C /path/to/vocabulary ai serve"),
    "ai suggest": _(GITHUB, "termloom ai suggest definition Pallet", "termloom ai suggest terms --module shipping --from report.md"),
    "ai gaps": _(READS, "termloom ai gaps --days 7"),
    "ai record": _(WRITES, "termloom ai record list", "termloom ai record yield"),
    "ci route": _(GITHUB, "termloom ci route --base origin/main"),
    "ci pages": _(GITHUB, "termloom ci pages url", "termloom ci pages publish _site"),
    "ci comment": _(GITHUB, "termloom ci comment 12 --marker checks --body-file comment.md"),
    "ci notify": _(GITHUB, "termloom ci notify --event event.json --event-name issues"),
    "ci triage": _(GITHUB, "termloom ci triage body.md", "termloom ci triage body.md --apply 12"),
    "ci accept": _(OWN, "termloom ci accept 12 --by ann --dry-run"),
}
