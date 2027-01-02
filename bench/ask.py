"""Does an AI assistant answer better when it gets the old and new text of a changed term with an outdated article?

Each question of questions.yaml is put to a model that has the real `termloom ai serve`, in three ways:

    nothing    get_article doesn't say that the article may be out of date
    warning    it says that a definition changed, and when
    texts      it also gives the definition before and after: what termloom does

In every way the model can look the term up itself, with get_term, and gets the definition that holds now. The answer is a
number, so no model judges another.

    uv run python bench/ask.py                                # how many answers it takes; nothing is asked
    uv run python bench/ask.py --run --model claude-haiku-5-5   # through Claude Code, on your Claude plan
    uv run python bench/ask.py --report                       # what is known so far
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

import yaml

HERE = Path(__file__).parent
WAYS = ("nothing", "warning", "texts")
TURNS = 12
WAIT = 300  # seconds for one answer
SYSTEM = ("You answer questions of colleagues at a transport company. Its vocabulary and the articles about it are in the tools: look up "
          "what you need there, and don't guess. End with a line of its own: ANSWER: and the number, without a unit.")


class Refused(Exception):
    """Nothing more can be asked: no sign-in, or the plan's limit is near."""


def questions() -> list[dict]:
    return yaml.safe_load((HERE / "questions.yaml").read_text(encoding="utf-8"))


# -- the vocabulary the questions are about ----------------------------------------------------------------------------

def make_project(root: Path) -> Path:
    """A project in Git: the terms and their articles, checked, and then a commit in which every definition changes."""
    import csv
    import io

    from termloom.apps.scaffold import init_project
    from termloom.changes.authoring import add_module_to_config, import_csv
    from termloom.files.config import load_config

    def git(*args: str, day: str) -> None:
        when = {"GIT_AUTHOR_DATE": f"{day}T12:00:00Z", "GIT_COMMITTER_DATE": f"{day}T12:00:00Z"}
        subprocess.run(["git", "-c", "user.name=Bench", "-c", "user.email=bench@example.org", *args], cwd=root, check=True,
                       capture_output=True, env={**os.environ, **when})

    root.mkdir(parents=True)
    init_project(root, title="Transport Vocabulary", base_iri="https://example.org/transport/", prefix="tr", repo="")
    add_module_to_config(load_config(root), "transport", "Transport", "vocabulary", "")
    table = io.StringIO()
    rows = csv.writer(table)
    rows.writerow(["id", "module", "label", "definition", "status"])
    rows.writerows([q["id"], "transport", q["name"], q["before"], "approved"] for q in questions())
    given = root.parent / f"{root.name}.csv"
    given.write_text(table.getvalue(), encoding="utf-8")
    import_csv(load_config(root), given)
    folder = root / "articles" / "transport"
    folder.mkdir(parents=True, exist_ok=True)
    for q in questions():
        (folder / f"{q['id']}.md").write_text(f"---\nabout: {q['id']}\nchecked: 2026-11-02\nchecked_by: Bea\n---\n# {q['title']}\n\n{q['article']}\n", encoding="utf-8")
    git("init", "-q", "-b", "main", day="2026-11-02")
    git("add", "-A", day="2026-11-02")
    git("commit", "-qm", "The vocabulary", day="2026-11-02")
    for q in questions():
        [file] = [p for p in (root / "vocab").rglob("*.ttl") if q["before"] in p.read_text(encoding="utf-8")]
        file.write_text(file.read_text(encoding="utf-8").replace(q["before"], q["after"]), encoding="utf-8")
    git("commit", "-qam", "New definitions", day="2026-12-01")
    return root


def told(answer: dict, way: str) -> dict:
    """What get_article answers in this way."""
    left_out = {"nothing": ("stale", "changes"), "warning": ("changes",), "texts": ()}[way]
    return {k: v for k, v in answer.items() if k not in left_out}


def serve(root: Path, way: str) -> int:
    """`termloom ai serve` for the project, which tells about outdated articles in this way only."""
    from termloom.apps import mcp
    from termloom.files.config import load_config

    def without(tool):
        def answer(self, **args):
            out = tool(self, **args)
            if "results" in out:
                return {**out, "results": [told(x, way) for x in out["results"]]}
            if "articles" in out and "main" in out["articles"]:
                return {**out, "articles": {**out["articles"], "main": told(out["articles"]["main"], way)}}
            return told(out, way)
        return answer

    for name in ("tool_get_article", "tool_search_articles", "tool_get_term"):
        setattr(mcp.Server, name, without(getattr(mcp.Server, name)))
    if way != "texts":  # the tool's own description tells of `changes`
        for tool in mcp.ARTICLE_TOOLS:
            said = tool["description"]
            tool["description"] = re.sub(r"When it may be out of date, `changes` .*?and say so\. ", "", said)
            if way == "nothing":
                tool["description"] = re.sub(r"whether it may be out of date \(.*?\), ", "", tool["description"])
    return mcp.serve(load_config(root))


# -- asking ------------------------------------------------------------------------------------------------------------

def answer_in(text: str) -> float | None:
    """The number on the last line ANSWER:."""
    found = re.findall(r"ANSWER:\W*(-?\d[\d,]*(?:\.\d+)?)", text or "")
    return float(found[-1].replace(",", "")) if found else None


def judge(q: dict, text: str) -> str:
    n = answer_in(text)
    if n is None:
        return "no answer"
    return "right" if n == q["right"] else "old" if n == q.get("old") else "wrong"


class ClaudeCode:
    """Claude Code on the plan it is signed in with: with these tools only, none of its own, and none of your settings."""

    script, system = HERE / "ask.py", SYSTEM  # hierarchy.py has its own

    def __init__(self, model: str, effort: str, most: float, folder: Path, start=subprocess.run):
        self.model, self.effort, self.most, self.folder, self.start = model, effort, most, folder, start
        self.used = 0.0
        (folder / "here").mkdir(exist_ok=True)
        (folder / "no-console").mkdir(exist_ok=True)

    def command(self, q: dict, way: str) -> list[str]:
        server = {"command": sys.executable, "args": [str(self.script), "--serve", str(self.folder / "project"), "--way", way]}
        return [shutil.which("claude") or "claude", "-p", q["question"], "--model", self.model, "--effort", self.effort,
                "--system-prompt", self.system, "--tools", "", "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence",
                "--max-turns", str(TURNS), "--output-format", "stream-json", "--verbose", "--strict-mcp-config",
                "--mcp-config", json.dumps({"mcpServers": {"termloom": server}}), "--allowedTools", "mcp__termloom"]

    def surroundings(self) -> dict[str, str]:
        """Without a key or a sign-in for the API, which costs money: only the plan."""
        kept = ("CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN")
        env = {k: v for k, v in os.environ.items() if k in kept or not k.startswith(("ANTHROPIC", "CLAUDE"))}
        return {**env, "ANTHROPIC_CONFIG_DIR": str(self.folder / "no-console"), "ENABLE_TOOL_SEARCH": "false"}

    def __call__(self, q: dict, way: str) -> dict:
        if self.used >= self.most:
            raise Refused(f"{self.used:.0%} of the plan's limit is used")
        done = self.start(self.command(q, way), cwd=self.folder / "here", env=self.surroundings(), stdin=subprocess.DEVNULL,
                          capture_output=True, encoding="utf-8", timeout=WAIT, check=False)
        events = [json.loads(line) for line in done.stdout.splitlines() if line.startswith("{")]
        begun = next((e for e in events if e.get("subtype") == "init"), {})
        end = next((e for e in events if e["type"] == "result"), None)
        if begun and begun.get("apiKeySource") != "none":
            raise Refused("Claude Code would use an API key, and not a plan")
        if begun and [s["status"] for s in begun.get("mcp_servers", [])] != ["connected"]:
            raise Refused(f"termloom ai serve didn't start: {begun.get('mcp_servers')}")
        for e in events:
            if e["type"] == "rate_limit_event":
                info = e["rate_limit_info"]
                shares = [info.get("utilization"), *(w.get("utilization") for w in (info.get("unifiedWindows") or {}).values())]
                self.used = max(x or 0.0 for x in shares)
        lost = end is not None and end["subtype"] == "error_max_turns"
        if end is None or (end.get("is_error") and not lost):
            raise Refused(str((end or {}).get("result") or done.stderr or "no answer").strip())
        said = [e["message"] for e in events if e["type"] == "assistant"]
        text = end.get("result") or ""
        return {"how": "no answer" if lost else judge(q, text), "answer": answer_in(text), "text": text,
                "calls": [[b["name"].removeprefix("mcp__termloom__"), b["input"]] for m in said for b in m["content"] if b["type"] == "tool_use"],
                "dollars": end.get("total_cost_usd", 0.0)}


def read(path: Path) -> list[dict]:
    return [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()] if path.exists() else []


def run(ask, out: Path, times: int, jobs: int, asked: list[dict] | None = None, ways: tuple = WAYS) -> str:
    """Ask what isn't in `out` yet, and write each answer there: a run that stopped goes on. Why it stopped, or ""."""
    done = {(r["id"], r["way"], r["time"]) for r in read(out)}
    todo = [(q, way, t) for t in range(1, times + 1) for q in asked or questions() for way in ways if (q["id"], way, t) not in done]
    lock, stopped = threading.Lock(), []

    def one(case) -> None:
        q, way, t = case
        if stopped:
            return
        try:
            got = ask(q, way)
        except (Refused, OSError, ValueError, subprocess.TimeoutExpired) as exc:  # not a wrong answer: asked again the next time
            with lock:
                if not isinstance(exc, subprocess.TimeoutExpired):
                    stopped.append(str(exc))
            return
        with lock, out.open("a", encoding="utf-8") as f:
            f.write(json.dumps({"id": q["id"], "way": way, "time": t, "control": "old" not in q, **got}, ensure_ascii=False) + "\n")

    with concurrent.futures.ThreadPoolExecutor(jobs) as pool:
        list(pool.map(one, todo))
    return stopped[0] if stopped else ""


# -- the report --------------------------------------------------------------------------------------------------------

def share(rows: list[dict], how: str = "right") -> str:
    """"40 of 48 (83%, 70 to 91%)": with the range it may lie in, 95 times of 100 (Wilson)."""
    n, k, z = len(rows), sum(r["how"] == how for r in rows), 1.96
    if not n:
        return "-"
    p, d = k / n, 1 + z * z / n
    middle, spread = (p + z * z / (2 * n)) / d, z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return f"{k} of {n} ({p:.0%}, {max(0, middle - spread):.0%} to {min(1, middle + spread):.0%})"


def report(rows: list[dict]) -> str:
    lines = ["| | Right, the change matters | Followed the old text | Right, controls | Tool calls for each answer |", "| --- | --- | --- | --- | --- |"]
    for way in WAYS:
        own = [r for r in rows if r["way"] == way]
        traps, controls = [r for r in own if not r["control"]], [r for r in own if r["control"]]
        if own:
            lines.append(f"| `{way}` | {share(traps)} | {share(traps, 'old')} | {share(controls)} | {sum(len(r['calls']) for r in own) / len(own):.1f} |")
    lines += ["", "Right, where not always:", ""]
    for name in dict.fromkeys(r["id"] for r in rows):
        own = [r for r in rows if r["id"] == name]
        if any(r["how"] != "right" for r in own):
            each = {way: [r for r in own if r["way"] == way] for way in WAYS}
            lines.append(f"- {name}: " + ", ".join(f"{way} {sum(r['how'] == 'right' for r in x)}/{len(x)}" for way, x in each.items() if x))
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    p.add_argument("--run", action="store_true", help="ask; without it nothing is asked")
    p.add_argument("--report", action="store_true", help="show the answers kept so far")
    p.add_argument("--model", default="claude-haiku-5-5")
    p.add_argument("--effort", default="medium")
    p.add_argument("--times", type=int, default=3, help="how often each question is asked in each way (default 3)")
    p.add_argument("--jobs", type=int, default=3, help="how many at the same time (default 3)")
    p.add_argument("--most", type=float, default=50, help="stop when so many percent of a limit of your plan is used (default 50)")
    p.add_argument("--out", type=Path, default=HERE / "results")
    p.add_argument("--serve", type=Path, help=argparse.SUPPRESS)
    p.add_argument("--way", choices=WAYS, help=argparse.SUPPRESS)
    args = p.parse_args(argv)
    if args.serve:
        return serve(args.serve, args.way)
    out = args.out / f"{args.model}-{args.effort}.jsonl"
    if args.report:
        print(report(read(out)))
        return 0
    if not args.run:
        n, left = len(questions()), len(questions()) * len(WAYS) * args.times - len(read(out))
        print(f"{n} questions, in {len(WAYS)} ways, {args.times} times: {left} answers to go. Nothing was asked; --run does.")
        return 0
    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="termloom-bench-") as tmp:
        make_project(Path(tmp) / "project")
        why = run(ClaudeCode(args.model, args.effort, args.most / 100, Path(tmp)), out, args.times, args.jobs)
    print(report(read(out)))
    if why:
        print(f"\nIt stopped: {why}. Start it again to go on.")
    return 1 if why else 0


if __name__ == "__main__":
    raise SystemExit(main())
