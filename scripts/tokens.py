"""termloom's design tokens: src/termloom/design/tokens.tokens.json -> templates/site/static/tokens.css.

    python scripts/tokens.py           # write tokens.css (and tidy the JSON's layout), and the design kit made from it
    python scripts/tokens.py --check   # fail when tokens.css is not what the JSON makes

The tokens are in the W3C Design Tokens Format (2025.10). Colours are written as hex; a colour in another
colour space (OKLCH) is converted to sRGB, clipped to what a screen shows. A colour's value in the dark
theme is in `$extensions.org.termloom.dark`; tokens.css gives them under `prefers-color-scheme: dark`, which
the theme switch turns on and off (article_site.INLINE_SCRIPT). Durations are 0 under
`prefers-reduced-motion: reduce`. Colour tokens are named without their
group (`--ink`); the others with it (`--radius-md`); a group's `$root` token is the group's name (`--radius`).
Uses the standard library only; tests/test_tokens.py runs it with --check.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "src" / "termloom" / "design" / "tokens.tokens.json"
TARGET = ROOT / "src" / "termloom" / "templates" / "site" / "static" / "tokens.css"
DARK = "org.termloom.dark"


def oklch_to_srgb(l: float, c: float, h: float) -> list[float]:  # noqa: E741 (its name in OKLCH)
    """OKLCH (Björn Ottosson's Oklab, in polar form) to sRGB components 0–1, clipped."""
    a, b = c * math.cos(math.radians(h)), c * math.sin(math.radians(h))
    l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s_ = (l - 0.0894841775 * a - 1.2914855480 * b) ** 3
    linear = [4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
              -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
              -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_]
    gamma = lambda x: 12.92 * x if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055  # noqa: E731
    return [min(1.0, max(0.0, gamma(x))) for x in linear]


def color(v: dict) -> str:
    """A colour value as CSS: #rrggbb, or rgba() when it is see-through."""
    space = v["colorSpace"]
    if space == "srgb":
        rgb = v["components"]
        if "hex" in v and [round(x * 255) for x in rgb] != [int(v["hex"][i:i + 2], 16) for i in (1, 3, 5)]:
            raise ValueError(f"{v}: components and hex differ")
    elif space == "oklch":
        rgb = oklch_to_srgb(*v["components"])
    else:
        raise ValueError(f"colour space {space} is not supported")
    n = [round(x * 255) for x in rgb]
    alpha = v.get("alpha", 1)
    if alpha != 1:
        return f"rgba({n[0]}, {n[1]}, {n[2]}, {alpha:g})"
    return "#" + "".join(f"{x:02x}" for x in n)


def dimension(v: dict) -> str:
    return f"{v['value']:g}{v['unit']}" if v["value"] else "0"


def value(kind: str, v) -> str:
    if kind == "color":
        return color(v)
    if kind == "dimension":
        return dimension(v)
    if kind == "duration":
        return f"{v['value']:g}{v['unit']}"
    if kind == "number":
        return f"{v:g}"
    if kind == "fontWeight":
        return str(v)
    if kind == "cubicBezier":
        return "cubic-bezier(" + ", ".join(f"{x:g}" for x in v) + ")"
    if kind == "fontFamily":
        names = [v] if isinstance(v, str) else v
        return ", ".join(f'"{n}"' if " " in n else n for n in names)
    if kind == "shadow":
        layers = v if isinstance(v, list) else [v]
        # A spread of 0 is left out: the same for box-shadow, and drop-shadow() takes none.
        keys = lambda s: ("offsetX", "offsetY", "blur") + (("spread",) if s.get("spread", {}).get("value") else ())  # noqa: E731
        return ", ".join(("inset " if s.get("inset") else "") + " ".join(dimension(s[k]) for k in keys(s))
                         + f" {color(s['color'])}" for s in layers)
    raise ValueError(f"token type {kind} is not supported")


def tokens(group: dict, path: list[str], kind: str | None = None):
    """(name, type, token) for every token in `group`, in the file's order; types are inherited."""
    kind = group.get("$type", kind)
    for key, item in group.items():
        if (key.startswith("$") and key != "$root") or not isinstance(item, dict):
            continue
        here = path if key == "$root" else [*path, key]
        if "$value" in item:
            yield here, item.get("$type", kind), item
        else:
            yield from tokens(item, here, kind)


def css_name(path: list[str]) -> str:
    return "--" + "-".join(path[1:] if path[0] == "color" else path)


def node_at(data: dict, ref: str) -> dict:
    node = data
    for k in ref[1:-1].split("."):
        node = node[k]
    return node


def is_ref(v) -> bool:
    return isinstance(v, str) and v.startswith("{") and v.endswith("}")


def resolve(data: dict, t: dict, dark: bool = False):
    """A token's value in the light or the dark theme; a reference ({color.good}) is followed, in the same
    theme, so a token that names another takes its dark value too."""
    for _ in range(20):
        v = t.get("$extensions", {}).get(DARK, t["$value"]) if dark else t["$value"]
        if not is_ref(v):
            return v
        t = node_at(data, v)
    raise ValueError(f"references go round in a circle: {t}")


def has_dark(data: dict, t: dict) -> bool:
    if DARK in t.get("$extensions", {}):
        return True
    return is_ref(t["$value"]) and has_dark(data, node_at(data, t["$value"]))


def build(data: dict) -> str:
    light, dark = [], []
    for path, kind, t in tokens(data, []):
        name = css_name(path)
        note = f" /* {t['$description']} */" if t.get("$description") else ""
        light.append(f"  {name}: {value(kind, resolve(data, t))};{note}")
        if has_dark(data, t):
            dark.append(f"  {name}: {value(kind, resolve(data, t, dark=True))};")
    head = ("/* termloom's design tokens. Made by scripts/tokens.py from src/termloom/design/tokens.tokens.json:\n"
            "   change them there, then run `python scripts/tokens.py`. */\n")
    still = [f"  {css_name(path)}: 0ms;" for path, kind, t in tokens(data, []) if kind == "duration"]
    return (head + ":root {\n" + "\n".join(light) + "\n}\n"
            + "@media (prefers-color-scheme: dark) {\n  :root {\n" + "\n".join("  " + x for x in dark) + "\n  }\n}\n"
            + ("@media (prefers-reduced-motion: reduce) {\n  :root {\n" + "\n".join("  " + x for x in still) + "\n  }\n}\n" if still else ""))


def layout(data, indent: int = 0) -> str:
    """The JSON with one token per few lines: each token's $value and $extensions on a line of their own."""
    pad, inner = " " * indent, " " * (indent + 2)
    if not isinstance(data, dict):
        return json.dumps(data, ensure_ascii=False)
    if "$value" in data:  # a token
        return "{ " + ", ".join(f"{json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in data.items()) + " }"
    lines = [f"{inner}{json.dumps(k)}: {layout(v, indent + 2)}" for k, v in data.items()]
    return "{\n" + ",\n".join(lines) + f"\n{pad}}}"


def main() -> int:
    data = json.loads(SOURCE.read_text(encoding="utf-8"))
    css = build(data)
    if "--check" in sys.argv:
        if TARGET.read_text(encoding="utf-8") != css:
            print(f"{TARGET.relative_to(ROOT)} is out of date: run python scripts/tokens.py")
            return 1
        return 0
    SOURCE.write_text(layout(data) + "\n", encoding="utf-8")
    TARGET.write_text(css, encoding="utf-8")
    print(f"wrote {TARGET.relative_to(ROOT)}")
    import design_kit  # the copy other tools take

    return design_kit.main()


if __name__ == "__main__":
    sys.exit(main())
