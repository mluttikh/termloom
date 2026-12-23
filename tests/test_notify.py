import io
import json
from pathlib import Path

from termloom.files.config import load_config
from termloom.services.notify import notification, send

WEBSITE = "### Term\n\nVehicle\n\n---\n_Sent from the website_\n<!-- termloom:website-form -->"


def event(**kw):
    issue = {"number": 7, "body": WEBSITE, "html_url": "https://github.com/o/r/issues/7", **kw.pop("issue", {})}
    return {"issue": issue, **kw}


def test_replies_by_people_on_website_feedback():
    e = event(action="created", comment={"body": "Thanks! <!-- termloom:x --> We'll fix it.", "user": {"type": "User"},
                                         "html_url": "https://github.com/o/r/issues/7#c1"})
    assert notification(e, "issue_comment") == {"issue": 7, "event": "comment", "text": "Thanks!  We'll fix it.",
                                                "url": "https://github.com/o/r/issues/7#c1"}
    assert notification({**e, "comment": {"body": "Linked", "user": {"type": "Bot"}}}, "issue_comment") is None
    assert notification(event(action="created", issue={"body": "from GitHub"}, comment={"body": "x", "user": {}}),
                        "issue_comment") is None
    assert notification(event(action="created", issue={"pull_request": {}}, comment={"body": "x", "user": {}}),
                        "issue_comment") is None
    closed = notification(event(action="closed", issue={"state_reason": "completed"}), "issues")
    assert closed == {"issue": 7, "event": "closed", "reason": "completed", "url": "https://github.com/o/r/issues/7"}


def test_send_posts_to_the_bot_with_the_secret(project_dir):
    (project_dir / "ontology.yaml").write_text((project_dir / "ontology.yaml").read_text()
                                               + "feedback:\n  endpoint: https://bot.example/\n  notify: true\n")
    cfg = load_config(project_dir)
    assert cfg.feedback.notify
    seen = {}

    def opener(req, timeout):
        seen.update(url=req.full_url, auth=req.get_header("Authorization"), body=json.loads(req.data))
        return io.BytesIO(b'{"ok": true, "sent": true}')

    assert send(cfg, {"issue": 7, "event": "closed"}, "s3cret", opener) == {"ok": True, "sent": True}
    assert seen == {"url": "https://bot.example/notify", "auth": "Bearer s3cret", "body": {"issue": 7, "event": "closed"}}


def test_the_triage_message_matches_what_the_bot_writes():
    from termloom.services.triage import EMAILED

    worker = (Path(__file__).parent.parent / "src/termloom/templates/project/feedback-bot/worker.js").read_text()
    assert EMAILED in worker
