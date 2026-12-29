"""termloom ai gaps: what AI assistants looked for in the vocabulary and didn't find, from the usage log that
termloom ai serve --usage-log keeps on this computer (usage_log.py), for the stewards.

    gaps(config, days)  {since, calls, missed, missed_without_text, feedback, most_asked}
    render(report)      the same, in words
"""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import timedelta

from ..files.config import Config
from ..services.usage_log import FILE, KEEP_DAYS, now, prune, read

SHOWN = 25  # lines per list


def gaps(config: Config, days: int = KEEP_DAYS, vocab=None) -> dict:
    """The log of the last `days` days, summed up. `vocab`: the project as termloom ai serve loads it (mcp.Vocabulary),
    for names, modules and what comes closest to a missed search; loaded here when not given."""
    prune(config.root, max(days, KEEP_DAYS))
    entries = read(config.root, days)
    report = {"since": (now() - timedelta(days=days)).date().isoformat(), "days": days, "calls": 0, "missed": [],
              "missed_without_text": 0, "feedback": [], "most_asked": [], "log": FILE}
    if not entries:
        return report
    own_vocab = vocab is None
    if own_vocab:
        from .mcp import Vocabulary

        vocab = Vocabulary.load(config)
    try:
        return _sum_up(config, entries, vocab, report)
    finally:
        if own_vocab:
            vocab.close()


def _sum_up(config: Config, entries: list[dict], v, report: dict) -> dict:
    calls = [e for e in entries if e.get("tool") != "report_feedback"]
    report["calls"] = len(calls)
    # Asked for and not found, by what was asked (case and spaces ignored).
    missed: dict[str, dict] = {}
    for e in calls:
        if not e.get("missed"):
            continue
        asked = " ".join(str(e.get("asked", "")).split())
        if not asked:
            report["missed_without_text"] += 1
            continue
        m = missed.setdefault(asked.casefold(), {"asked": asked, "times": 0, "last": "", "tools": set()})
        m["times"] += 1
        m["last"] = max(m["last"], str(e.get("at", ""))[:10])
        m["tools"].add(e.get("tool", ""))
    rows = sorted(missed.values(), key=lambda m: (-m["times"], m["asked"].casefold()))
    for m in rows:
        m["tools"] = sorted(m["tools"])
        hits = v.call("search", {"text": m["asked"], "limit": 1, "statuses": None}) if m["asked"] else []
        if hits:
            h = hits[0]
            m["closest"] = {"iri": h["key"], "name": h["name"], "status": h.get("status") or "approved"}
    report["missed"] = rows
    # The entities found most often.
    counts = Counter(x["iri"] for e in calls for x in e.get("found", [])[:1])
    names = v.call("names", {"keys": sorted(counts)}) if counts else {}
    report["most_asked"] = [{"iri": k, "name": names.get(k, k), "times": n} for k, n in counts.most_common(10)]
    # What assistants reported, by module, with its steward.
    by_module: dict[str, list] = defaultdict(list)
    about = sorted({e["about"] for e in entries if e.get("tool") == "report_feedback" and e.get("about")})
    names = v.call("names", {"keys": about}) if about else {}
    for e in entries:
        if e.get("tool") != "report_feedback":
            continue
        item = v.items.get(e.get("about", ""))
        module = item.module.id if item is not None and item.module else ""
        by_module[module].append({"kind": e.get("kind", "other"), "about": e.get("about", ""),
                                  "name": names.get(e.get("about", ""), e.get("about", "")),
                                  "text": e.get("text", ""), "at": str(e.get("at", ""))[:10]})
    for mid in sorted(by_module, key=lambda m: (m == "", m)):
        mod = next((m for m in config.modules if m.id == mid), None)
        report["feedback"].append({"module": mid, "title": mod.title if mod else "",
                                   "steward": mod.steward if mod else "", "items": by_module[mid]})
    return report


def render(report: dict) -> str:
    """The report in words, for a steward."""
    if not report["calls"] and not report["feedback"]:
        return (f"Nothing in the usage log of the last {report['days']} days ({report['log']}). It is kept only "
                "when termloom ai serve runs with --usage-log, on the computer it runs on.")
    lines = [f"What AI assistants asked the vocabulary since {report['since']}: {report['calls']} questions."]
    if report["missed"]:
        lines += ["", "Asked for, but not found:"]
        for m in report["missed"][:SHOWN]:
            times = f"{m['times']}×" if m["times"] > 1 else "1×"
            close = m.get("closest")
            hint = ""
            if close and close["status"] != "approved":
                hint = f" (the vocabulary has it as a {close['status']} entry: {close['name']})"
            elif close:
                hint = f" (closest: {close['name']}; another name of it?)"
            lines.append(f"  {times:>4} {m['asked']}{hint}, last on {m['last']}")
        if len(report["missed"]) > SHOWN:
            lines.append(f"  … and {len(report['missed']) - SHOWN} more (--json for all)")
    if report["missed_without_text"]:
        lines += ["", f"{report['missed_without_text']} more found nothing; what was asked isn't kept "
                      "(--usage-log counts)."]
    if report["feedback"]:
        lines += ["", "Reported by assistants:"]
        for group in report["feedback"]:
            head = (f"{group['title']} (steward {group['steward']})" if group["steward"] else group["title"]) \
                if group["module"] else "Not about one term"
            lines.append(f"  {head}:")
            for x in group["items"]:
                on = f"{x['name']}: " if x["about"] else ""
                lines.append(f"    {x['kind']}: {on}{x['text']} ({x['at']})")
    if report["most_asked"]:
        lines += ["", "Asked for most: " + ", ".join(f"{x['name']} ({x['times']})" for x in report["most_asked"]) + "."]
    return "\n".join(lines)
