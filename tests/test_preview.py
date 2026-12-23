"""A pull request's preview has the pages its changes affect; the others are the same on the website, where the
links to them go."""

import json
import posixpath
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from termloom.apps.cli import main
from termloom.files.config import load_config
from termloom.publishing.preview import every_page_because

DEMO = Path(__file__).parent.parent / "examples" / "acme-logistics"
pytestmark = pytest.mark.filterwarnings("ignore:ConjunctiveGraph is deprecated:DeprecationWarning")


def git(root, *args):
    subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.org", *args], cwd=root, check=True, capture_output=True)


@pytest.fixture(scope="module")
def website(tmp_path_factory):
    """The demo, committed on main, and its website."""
    root = tmp_path_factory.mktemp("demo") / "acme"
    shutil.copytree(DEMO, root, ignore=shutil.ignore_patterns("dist", ".termloom"))
    git(root, "init", "-q", "-b", "main")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "start")
    out = root.parent / "site"
    assert main(["-C", str(root), "build", "--full", "--out", str(out)]) == 0
    return root, out


def edit(root, path, old, new):
    text = (root / path).read_text(encoding="utf-8")
    assert old in text, (path, old)
    (root / path).write_text(text.replace(old, new), encoding="utf-8")


def definition(root):
    edit(root, "vocab/shipping/pallet.ttl", "A flat transport structure", "A flat structure")


def name(root):
    edit(root, "vocab/shipping/pallet.ttl", 'skos:prefLabel "Pallet"@en', 'skos:prefLabel "Load pallet"@en')


def moved(root):
    edit(root, "vocab/shipping/pallet.ttl", "skos:broader acme:shipping-unit", "skos:broader acme:shipment")


def gone(root):
    (root / "vocab/shipping/euro-pallet.ttl").unlink()


def article(root):
    f = min((root / "articles").rglob("*.md"))
    f.write_text(re.sub(r"\[\[[^\]]+\]\]", "it", f.read_text(encoding="utf-8")), encoding="utf-8")


def pages_of(site: Path) -> dict[str, str]:
    """What each entity's page says (its article, and the page for machines), wherever the site is published."""
    out = {}
    for f in [f for d in "coig" for f in (site / d).glob("*.html")]:
        html = re.search(r"<article.*</article>", f.read_text(encoding="utf-8"), re.DOTALL)[0]
        html = re.sub(r'<p class="fb-jump">.*?</p>', "", html, flags=re.DOTALL)  # a preview has its own feedback
        out[f"{f.parent.name}/{f.name}"] = re.sub(r"preview/pr-7/", "", html + f.with_suffix(".md").read_text(encoding="utf-8")
                                                  + f.with_suffix(".ttl").read_text(encoding="utf-8"))
        out[f"{f.parent.name}/{f.name}"] = " ".join(out[f"{f.parent.name}/{f.name}"].split())
    return out


@pytest.mark.parametrize("change", [definition, name, moved, gone, article])
def test_what_a_preview_leaves_out_is_the_same_on_the_website(website, tmp_path, change):
    root, site = website
    shutil.copytree(root, tmp_path / "acme")
    root = tmp_path / "acme"
    change(root)
    for out, extra in (("preview", []), ("whole", ["--full"])):
        assert main(["-C", str(root), "build", "--out", str(tmp_path / out), "--preview-base", "main", "--preview-number", "7", *extra]) == 0
    now, before, small = pages_of(tmp_path / "whole"), pages_of(site), pages_of(tmp_path / "preview")
    differ = {p for p in now if now[p] != before.get(p)}
    assert differ <= set(small), f"missing: {sorted(differ - set(small))}"
    assert differ and len(small) < len(now)  # and it is smaller
    check_links(tmp_path / "preview", site)


def check_links(preview: Path, site: Path) -> None:
    """Every link and every address in the data leads to a page: of the preview, or of the website above it."""
    root = "preview/pr-7/"

    def there(path):
        path = posixpath.normpath(path)
        return (preview / path[len(root):]).is_file() if path.startswith(root) else (site / path).is_file()
    seen = 0
    for f in preview.rglob("*.html"):
        where = posixpath.join(root, f.parent.relative_to(preview).as_posix())
        for href in re.findall(r'\s(?:href|src)="([^"#?:]+)[^":]*"', f.read_text(encoding="utf-8")):
            assert there(posixpath.join(where, href)), (f.name, href)
            seen += 1
    for f in [*preview.glob("m/*.js"), *preview.glob("map/*.js"), *preview.glob("search/**/*.js"), *preview.glob("network/*.js")]:
        for path in re.findall(r'"((?:\.\./)*[coig]/[^"]+\.html)"', f.read_text(encoding="utf-8")):
            assert there(root + path), (f.name, path)
            seen += 1
    assert seen > 500
    page = (preview / "index.html").read_text(encoding="utf-8")
    assert "open on the website" in page


def test_machines_find_the_pages_too(website, tmp_path):
    root, _ = website
    shutil.copytree(root, tmp_path / "acme")
    definition(tmp_path / "acme")
    out = tmp_path / "p"
    assert main(["-C", str(tmp_path / "acme"), "build", "--out", str(out), "--preview-base", "main", "--preview-number", "7"]) == 0
    entities = json.dumps(json.loads((out / "api/digest.json").read_text(encoding="utf-8")))
    assert '"c/pallet.html"' in entities and '"../../c/carrier.html"' in entities


def test_a_preview_has_every_page_when_the_change_may_touch_them_all(website):
    cfg = load_config(website[0])
    assert every_page_because(cfg, ["vocab/shipping/pallet.ttl", "provenance/vocab/shipping/pallet.yaml", "README.md",
                                    ".github/workflows/x.yml", "questions/shipping.yaml"]) == ""
    for path in ("ontology.yaml", "shapes/extra.ttl", "reviews/x.yaml", "views/x.json", "data/mart.json", "something/new.txt"):
        assert every_page_because(cfg, ["vocab/shipping/pallet.ttl", path]) == path
