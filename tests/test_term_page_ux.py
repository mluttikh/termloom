"""The term page's first lines and feedback panel (GUI proposal, wave 1): who looks after the term under its name,
two feedback buttons with one set of names, and no setup advice for the site's readers."""

from termloom.authoring import add_module_to_config, import_csv
from termloom.cli import main
from termloom.config import load_config
from termloom.project import load_project
from termloom.scaffold import init_project
from termloom.site import SiteBuilder


def test_the_name_is_followed_by_who_looks_after_it(config, tmp_path):
    out = tmp_path / "site"
    SiteBuilder(load_project(config), out).build()
    page = (out / "c" / "truck.html").read_text(encoding="utf-8")
    meta = page[page.index('<p class="meta muted small">'):]
    meta = meta[:meta.index("</p>")]
    assert "Steward" in meta and "@fleet-owner" in meta and '<a href="#ask">Ask a question</a>' in meta
    assert 'id="ask"' in page  # where it jumps to
    # Two buttons; the kinds of change under the second, with the same names as on feedback.html.
    aside = page[page.index('<aside class="feedback"'):page.index("</aside>")]
    assert 'class="btn primary"' in aside and ">Ask or comment<" in aside
    assert '<summary class="btn">Suggest a change</summary>' in aside
    assert "Comment or ask a question" not in page and "Suggest changes" not in page
    assert '<p class="fb-jump">Is this right?' in page  # on a phone, under the definition
    assert "Ask or comment" in (out / "feedback.html").read_text(encoding="utf-8")


def test_without_feedback_readers_see_no_setup_advice(tmp_path, capsys):
    root = tmp_path / "p"
    init_project(root, title="Plain", base_iri="https://example.org/plain/", prefix="p")
    add_module_to_config(load_config(root), "fleet", "Fleet", "taxonomy", "")
    (root / "g.csv").write_text("id,module,label,definition\ntruck,fleet,Truck,A large motor vehicle.\n")
    import_csv(load_config(root), root / "g.csv")
    assert main(["-C", str(root), "build", "--out", str(tmp_path / "site")]) == 0
    page = (tmp_path / "site" / "c" / "truck.html").read_text(encoding="utf-8")
    assert "ontology.yaml" not in page and "not set up" not in page
    assert '<aside class="feedback"' not in page and "fb-jump" not in page
    assert "Add github.repo" in capsys.readouterr().err  # said to whoever builds it
