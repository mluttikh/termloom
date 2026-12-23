"""Without the right to change the vocabulary, a way to add something leads to sign-in rather than to a form that
can't be saved (app.js mayChange). A visitor of a published editor once got "Cannot read properties of null"."""

import re
from pathlib import Path

from editor_source import EDITOR, SHARED, screens

ROOT = Path(__file__).resolve().parents[1]
APP = screens()


def body(name: str) -> str:
    start = APP.index(f"function {name}(")
    return APP[start:APP.index("\n}\n", start)]


def test_the_new_term_panel_asks_first():
    first = body("quickAdd").split("\n")[1].strip()
    assert first == "if (!mayChange()) return;"


def test_the_sidebar_buttons_that_add_ask_first():
    for button in ("ed-new-class", "ed-new-property", "ed-new-article"):
        line = re.search(rf'\$\("#{button}"\)\.addEventListener\("click", (.+)\);', APP).group(1)
        assert "mayChange()" in line, button


def test_without_a_sign_in_it_leads_to_signing_in():
    rule = body("mayChange")
    assert 'go("signin")' in rule and "canWrite" in rule


def test_save_is_never_turned_off():
    """A turned-off Save doesn't say why (Primer, Saving): it stays on, and says "No changes to save" beside it."""
    buttons = re.findall(r'const saveBtn = h\("button", \{[^}]*\}', APP)
    assert len(buttons) >= 3 and not any("disabled" in b for b in buttons), buttons
    for name in ("save", "saveItem"):  # the forms' own, not the nested save( of other screens
        start = APP.index(f"async function {name}()")
        assert "return nothingToSave();" in APP[start:APP.index("\n}\n", start)], name
    assert "saveBtn.disabled = !" not in APP


def test_several_values_are_chips_everywhere_in_the_forms():
    """Other names in the + New term panel and a term's experts are chips, as in the full form (chipList): no
    "separated by ;" box. Table view keeps semicolons, as the spreadsheets do."""
    assert "const otherIn = chipList(" in body("quickAdd")
    assert 'chipList(form.experts ||= [], { ro, label: "Experts"' in APP
    assert 'separated by ;"' not in APP and 'separated by ";"' not in APP


def test_the_palette_knows_the_words_people_use():
    """Actions are found by task words (matchAction), the rare ones only when typed for."""
    acts = body("actions")
    for title, word in [("Deprecate this term…", "retire"), ("Change the other names", "synonym"),
                        ("Change the broader term", "parent"), ("download for Excel", "export")]:
        line = next(x for x in acts.splitlines() if title in x)
        assert word in line and ("also:" in line or "fieldAction(" in line), title
    assert "if (!q) return a.rare ? null : a;" in body("matchAction")
    assert "actions().map((a) => matchAction(a, q))" in APP


def test_the_editor_has_fixed_places_with_a_status_bar():
    """The status bar says where the changes are, the save state (the one place that sets it: saveStatus) and the module's
    problems; the contributors' guide says which place is for what."""
    index = (EDITOR / "index.html").read_text(encoding="utf-8")
    for part in ('id="ed-statusbar"', 'id="ed-sb-where"', 'id="ed-sb-save"', 'id="ed-sb-checks"'):
        assert part in index
    app = APP
    assert app.count("editor.statusEl.textContent =") == 1 == body("saveStatus").count("editor.statusEl.textContent =")  # so the status bar says it too
    assert "isShell" not in app and "old layout" not in app  # there is one layout
    css = (EDITOR / "editor.css").read_text(encoding="utf-8")
    assert "data-layout" not in css and "data-layout" not in index
    # the inspector: beside a term, class or individual, with its feedback and history
    assert 'id="ed-inspector"' in index
    for name in ("renderPage", "renderForm", "renderItemForm"):
        assert "renderInspector(" in body(name), name
    assert "feedbackList(" in body("renderInspector") and "loadHistory(" in body("renderInspector")
    # the navigator: the module switcher keeps the select's value, and follows it
    switcher = (EDITOR / "switcher.js").read_text(encoding="utf-8")
    assert 'role: "combobox"' in switcher and 'role: "listbox"' in switcher and 'dispatchEvent(new Event("change"))' in switcher
    assert "switcher?.sync()" in body("setModule")
    guide = (ROOT / "docs" / "contributing" / "index.md").read_text(encoding="utf-8")
    assert "### Where things go" in guide
    assert "#where-things-go" in (ROOT / ".github" / "pull_request_template.md").read_text(encoding="utf-8")


def test_a_dialog_has_one_footer_of_buttons():
    """In a dialog only the last row of buttons stays at the bottom, on the dialog's own colour: two sticky rows
    once covered the text of Your changes (in review) and each other."""
    css = (EDITOR / "editor.css").read_text(encoding="utf-8")
    assert ".ed-dialog .ed-actions { position: static; background: none; }" in css
    assert re.search(r"\.ed-dialog > \.ed-actions:last-child \{[^}]*position: sticky;[^}]*background: var\(--card\)", css)
    assert body("showChanges").count('class: "ed-actions" }') <= 1 + body("showChanges").count("} else")  # one per way through


def test_the_editor_opens_on_an_inbox():
    """The Workspace is an Inbox in fixed sections, beside Your work; only the asks of people
    count on the Workspace button, J and K move through it, and its file is served."""
    assert body("route").rstrip().rstrip("}").rstrip().endswith("renderInbox();")  # what no address names
    for title in ("Needs your decision", "Needs your fix", "New from people", "Waiting on others"):
        assert f'"{title}"' in APP, title
    assert "drawWaiting(wait)" in body("renderInbox")  # what waits project-wide, not only what asks you
    assert "asksCount(" in body("refreshInbox") and 'h2", {}, "Suggestions")' in body("renderInbox")
    assert '"Done")' in body("drawInbox") and '"Snooze")' in body("drawInbox")
    assert 'e.key === "j"' in body("shortcut")
    assert '"inbox.js"' in (ROOT / "src/termloom/editor_site.py").read_text()


def test_a_term_form_keeps_its_head_in_view():
    """A term's form has a head that stays in view: its name, a version pill that says where
    the term is (published, in your changes, in review, deprecated) and follows a save, the steward and the
    proposals of others that change it."""
    assert "...termHead(form, name, moduleTitle, view)" in body("renderForm")
    head = body("termHead")
    assert "versionState(" in head and "steward" in head and "Pending changes (" in head
    state = body("versionState")
    for words in ("in your changes", "in review", "not committed", '"Published"'):
        assert words in state, words
    assert "versionState(" in body("refreshChanges")
    assert ".ed-form-head { position: sticky;" in (EDITOR / "editor.css").read_text()


def test_a_form_has_its_status_on_top_and_the_definition_after_the_name():
    """The status is beside the name, as on the website, and follows the Status field; the definition is the
    second field, before the other names, in the forms for terms and for the ontology."""
    assert body("termHead").count("statusMark(form)") == 1
    assert "statusBadge(form.status)" in body("drawStatusMark") and "drawStatusMark(editor.form)" in body("updateFormState")
    form = body("renderForm")
    assert form.index("field(TITLES.name") < form.index("field([TITLES.definition") < form.index("field([TITLES.source") < form.index("field([TITLES.otherName")
    onto = body("renderItemForm")
    assert "statusMark(form)" in onto
    assert onto.index("field(TITLES.name") < onto.index('"Description" : "Definition"') < onto.index("field(TITLES.otherName")


def test_show_changes_marks_each_changed_field():
    """Show changes compares the form with the published version (the official file when the term's
    file is among your changes), marks each changed field with what it was, and follows the typing."""
    assert '"Show changes"' in body("termHead")
    marks = body("markChanges")
    assert "publishedForm()" in marks and '"Before: "' in marks and "ed-changed-mark" in marks and "Nothing changed" in marks
    assert "changesNow()" in body("publishedForm") and "editor.original" in body("publishedForm")
    assert "markChanges()" in body("updateFormState")


def test_the_form_shows_what_the_term_has():
    """A field or section that is empty and not required is hidden, + Add field (with a search)
    brings it back; linked terms carry a status dot and open in a peek beside the form, with the ones before and
    after them, and a modifier key still goes there."""
    assert "if (!ro) addFieldMenu(" in body("renderForm")
    menu = body("addFieldMenu")
    assert "required(" in menu and '"+ Add field"' in menu and '"Find a field"' in menu and "Hidden while empty" in menu
    assert ".ed-form .ed-field[hidden] { display: none; }" in (EDITOR / "editor.css").read_text()
    chips = body("picker")
    assert "ed-dot s-" in chips and "peek(values(), n)" in chips and "e.metaKey || e.ctrlKey" in chips
    look = body("peek")
    assert '"‹ Back"' in look and '"Open"' in look and "of ${list.length}" in look and 'e.key === "Escape"' in look


def test_a_part_of_a_term_is_edited_in_place_from_read_mode():
    """Read mode has a pencil (with a name) on the card, How to use and Examples; it opens just
    that part with Save and Cancel beside it, checks before saving, and leaving unsaved asks first (editor.save)."""
    assert "sectionPencils(article, v)" in body("renderPage")
    assert '"aria-label": `Edit ${part.name}`' in body("sectionPencils")
    for where in ('".card-top"', '"section.usage"', '"section.examples"'):
        assert where in APP, where
    part = body("editPart")
    assert '"Save"' in part and '"Cancel")' in part and 'e.key === "Escape"' in part and "inline: true" in part
    saving = body("saveInline")
    assert "V.check(" in saving and "B.commit(" in saving and "Nothing to save" in saving
    assert "editor.save ? editor.save()" in APP and "editor.inline) return;" in body("updateFormState")


def test_essentials_is_a_choice_that_says_what_it_hides():
    """Essentials or Full (the default) is each person's choice; Essentials hides only what
    ESSENTIALS_HIDES lists (What's hidden shows the same list), keeps a part that holds something, marks the
    structural actions instead of leaving them out, and the palette keeps them all."""
    assert 'localStorage.getItem(VIEW_KEY) === "essentials"' in APP
    assert "ESSENTIALS_HIDES" in body("essentialsForm") and "ESSENTIALS_HIDES" in body("whatsHidden")
    assert "holds[title]" in body("essentialsForm")
    actions = body("termActions")
    assert "fullOnly(what)" in actions and "· Full view" in actions
    assert "viewSwitch()" in body("renderInbox")
    palette = body("actions")
    for action in ("askMerge", "askRename", "askDelete", "What's hidden in Essentials"):
        assert action in palette, action


def test_saving_can_go_on_to_checking_and_submitting():
    """On GitHub, Save has its choice beside it (Save, or Save and submit…, remembered); the
    changes are checked before submitting (what changed in each, Change, and that nothing is published until a
    maintainer approves it); in review, Save says it goes to the proposal; slow GitHub steps are said."""
    split = body("saveButtons")
    assert "and submit…" in split and '"Save options"' in split and "Save to proposal #" in split and "SAVE_KEY" in split
    assert "showChanges()" in body("saveThen") and "...saveButtons(saveBtn, save)" in body("renderForm")
    changes = body("showChanges")
    assert '"Check your changes"' in changes and "Nothing is published until a maintainer approves it." in changes
    assert '"Change")' in changes and "changeWords(dlg)" in changes and "parts.filter(Boolean)" in changes
    backends = (EDITOR / "backends.js").read_text()
    for step in ("Starting your changes on GitHub…", "Checking that nobody else changed it…", "Saving on GitHub…", "Opening your proposal on GitHub…"):
        assert f'this.step("{step}")' in backends, step


def test_ai_drafts_are_tracked_suggestions_with_the_checks_verdict():
    """An AI draft shows what it changes, what the checks would say, and Keep / Edit /
    Discard (with a reason, counted when saved); definitions can be compared three at a time; other names and
    translations are ticked and kept at once, with a preview."""
    box = body("aiBox")
    assert '"Compare three drafts"' in box and "run(3)" in box
    assert '"Keep"' in box and '"Edit"' in box and '"Discard"' in box and "DISCARD_REASONS" in box
    assert "Passes the checks." in box and "definitionHelp(" in box and "wordDiff(was, d.value)" in box
    assert "Other names will be: " in box and "Keep ${pick.length === items.length" in box
    assert "B.commit(changes, message, ai, editor.aiDiscarded || [])" in APP and "discarded" in (EDITOR / "backends.js").read_text()


def test_the_review_room_is_a_list_beside_a_detail():
    """The Review room has the queue beside the proposal, In short said from the
    changes, where it stands, marks by word, Viewed per term until its changes change, and a preview."""
    room = body("renderReviewRoom")
    assert "reviewQueue(others, n)" in room
    assert "proposalSummary(entities)" in room and "Said from the changes below." in room
    assert "Already published. " in room and "Conflicted. " in room
    assert "changesKey(e)" in room and "Changed since you viewed it" in room and "Preview as accepted" in room
    assert "wordDiff(c.from, c.to)" in body("changeText") and "modelWith" in room
    assert "conflicted:" in (EDITOR / "backends.js").read_text()


def test_every_view_of_a_module_has_its_head():
    """A module's overview, table, board and map share one head: the views to switch between, + New term and
    More actions, which has Import a spreadsheet (found without the palette); no rows of buttons besides."""
    for name, view in (("renderModule", '"module"'), ("renderTable", '"table"'), ("renderBoard", '"board"'), ("renderMap", '"map"')):
        assert "moduleHead(" in body(name) and view in body(name), name
    assert '"Overview"], ["table", "Table"], ["board", "Board"], ["map", "Map"]' in APP
    actions = body("moduleActions")
    for label in ("Match with other vocabularies", "Find and replace…", "Download for Excel", "Import a spreadsheet…", "New from a pattern"):
        assert label in actions, label
    assert '"Table view")' not in body("renderModule") and '"Back")' not in body("renderBoard") + body("renderTable")


def test_the_settings_screen_has_every_project_setting_and_its_values_only_on_this_computer(config):
    """Item 28: what each project setting does, for the Settings screen; what the project set, and the file, only
    in termloom edit: the website's settings.json is public."""
    from termloom.config import SETTINGS
    from termloom.editor_data import settings

    local, site = settings(config, "local"), settings(config, "github")
    assert local["configFile"] == "ontology.yaml" and local["settingsHelp"] == [list(x) for x in SETTINGS]
    assert local["projectValues"]["title"] == config.title and "title:" in local["configText"]
    assert site["projectValues"] is None and site["configText"] is None and site["settingsHelp"]
    from termloom import editing

    app = APP
    assert "if (params.settings !== undefined) return renderSettings(params.settings);" in app
    assert 'const DENSITY_KEY = "termloom.editor.density";' in app and "rowHeight: compact() ? 22 : 26" in app
    assert 'const PICTURES_KEY = "termloom.editor.pictures";' in app and '"Show the picture")' in app  # Always / On request
    index = (Path(editing.__file__).parent / "editor" / "index.html").read_text(encoding="utf-8")
    assert 'id="ed-sb-settings" href="#settings">Settings</a>' in index


def test_the_picture_walks_and_its_arrow_keys_follow_the_hierarchy():
    """Report 'Term connections diagram', 8 and 9: Centre on it with a trail back and a slide that respects reduced
    motion; Up broader, Down narrower, Left and Right beside it, else the nearest box; each box said with how it
    relates to the centre."""
    from termloom import editing

    view = (Path(editing.__file__).parent / "editor" / "lensview.js").read_text(encoding="utf-8")
    for part in ('button("Centre on it", () => centreOn(k))', 'button(`Back to ${back.name}`', '"(prefers-reduced-motion: reduce)"',
                 "const next = along(selected, e.key) || nearest(selected, ...dirs[e.key]);", 'e.key === "c" || e.key === "C"',
                 'return `${e.from === c ? "broader" : "narrower"}', 'if (n.context) return "beside it";',
                 'zoomStep(e.key === "-" ? -1 : 1);', 'zoomGestures(pane,'):
        assert part in view, part


def test_the_screens_and_app_js_agree_on_what_they_share():
    """Each screen is a file that reads app.js's state and functions as E.<name> (shared.js). A name app.js doesn't
    share would only fail when someone gets there; app.js itself is never imported, as that starts a second editor."""
    app = (EDITOR / "app.js").read_text(encoding="utf-8")
    listed = app[app.index("\nshare({\n"):app.index("\n});\n", app.index("\nshare({\n"))]
    getters = re.findall(r"\bget (\w+)\(\)", listed)
    names = getters + re.findall(r"\w+", re.sub(r"^  get .*$", "", listed, flags=re.MULTILINE).split("share({")[1])
    assert len(names) == len(set(names))
    state = set(re.findall(r"^let (\w+)", app, re.MULTILINE)) | set(re.findall(r"\w+", " ".join(re.findall(r"^let ([\w, ]+);", app, re.MULTILINE))))
    assert not (set(names) - set(getters)) & state, "state is shared with a getter, or a screen keeps what it was at the start"
    used = set()
    for file in EDITOR.glob("*.js"):
        text = file.read_text(encoding="utf-8")
        assert "./app.js" not in text, file.name
        if SHARED in text and file.name != "app.js":
            here = set(re.findall(r"(?:(?<=\.\.\.)|(?<![\w.]))E\.(\w+)", text))
            assert here <= set(names), (file.name, here - set(names))
            used |= here
            for name in re.findall(r"(?:(?<=\.\.\.)|(?<![\w.]))E\.(\w+) = ", text):
                assert f"set {name}(" in listed, (file.name, name)
    assert used == set(names), set(names) - used
