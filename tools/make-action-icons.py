"""The Android app's action icons (4.16, ARCHITECTURE §11.7), drawn from the app's own icons (index.html's sprite).

For each action of js/core/app-links.js it writes, under android/app/src/main/res/drawable/:
  ic_act_<action>.xml      the 24 dp line icon a widget draws (white, tinted by the widget);
  ic_sc_<action>.xml       the shortcut's adaptive icon: the app's dark background ...
  ic_sc_<action>_fg.xml    ... and the icon in the accent, twice its size in the middle (like ic_shortcut_ride);
and line icons alone: ic_act_<week|next|streak|challenge>.xml, the widgets' other contents, and
ic_btn_<plus|check|play|stop>.xml, the buttons of a Today widget's rows.
Usage:  python tools/make-action-icons.py      (no packages needed; files are written with LF endings)
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "android" / "app" / "src" / "main" / "res" / "drawable"
ACTIONS = {"ride": "bike", "workout": "dumbbell", "walk": "walk", "run": "run", "outride": "cycle", "water": "drop",
           "fasting": "fasting", "supplements": "pill", "food": "food", "scan": "barcode", "weight": "weight",
           "measures": "tape", "height": "height", "search": "search"}
# line icons alone: the widgets' contents beside Today's tiles, and the buttons of a widget's rows (a tile's + to log,
# check to take, play to start, stop to end)
LINES = {"ic_act_week": "progress", "ic_act_next": "calendar", "ic_act_streak": "flame", "ic_act_challenge": "trophy",
         "ic_btn_plus": "plus", "ic_btn_check": "check", "ic_btn_play": "play", "ic_btn_stop": "stop"}
ACCENT = "#FFFF3D8F"


def num(v):
    return float(v)


def fmt(v):
    s = f"{v:.3f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def circle(a):
    cx, cy, r = num(a["cx"]), num(a["cy"]), num(a["r"])
    return f"M{fmt(cx - r)},{fmt(cy)}a{fmt(r)},{fmt(r)} 0,1 0,{fmt(2 * r)},0a{fmt(r)},{fmt(r)} 0,1 0,{fmt(-2 * r)},0z"


def rect(a):
    x, y, w, h = num(a["x"]), num(a["y"]), num(a["width"]), num(a["height"])
    r = min(num(a.get("rx", "0")), w / 2, h / 2)
    if r <= 0:
        return f"M{fmt(x)},{fmt(y)}h{fmt(w)}v{fmt(h)}h{fmt(-w)}z"
    return (f"M{fmt(x + r)},{fmt(y)}h{fmt(w - 2 * r)}a{fmt(r)},{fmt(r)} 0,0 1,{fmt(r)},{fmt(r)}v{fmt(h - 2 * r)}"
            f"a{fmt(r)},{fmt(r)} 0,0 1,{fmt(-r)},{fmt(r)}h{fmt(-(w - 2 * r))}a{fmt(r)},{fmt(r)} 0,0 1,{fmt(-r)},{fmt(-r)}"
            f"v{fmt(-(h - 2 * r))}a{fmt(r)},{fmt(r)} 0,0 1,{fmt(r)},{fmt(-r)}z")


def shapes(symbol):
    """[(pathData, rotate or None)] of a symbol's circles, rects and paths, in order."""
    out = []
    for tag, attrs in re.findall(r"<(circle|rect|path)\s([^>]*?)/?>", symbol):
        a = dict(re.findall(r'([\w-]+)="([^"]*)"', attrs))
        d = circle(a) if tag == "circle" else rect(a) if tag == "rect" else a["d"]
        rot = re.match(r"rotate\(([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\)", a.get("transform", ""))
        out.append((d, rot.groups() if rot else None, a.get("fill") == "currentColor"))
    return out


def paths(items, color, indent):
    lines = []
    for d, rot, filled in items:
        if filled:
            p = f'{indent}<path\n{indent}    android:fillColor="{color}"\n{indent}    android:pathData="{d}" />'
        else:
            p = (f'{indent}<path\n{indent}    android:fillColor="#00000000"\n{indent}    android:pathData="{d}"\n'
                 f'{indent}    android:strokeWidth="2"\n{indent}    android:strokeColor="{color}"\n'
                 f'{indent}    android:strokeLineCap="round"\n{indent}    android:strokeLineJoin="round" />')
        if rot:
            p = (f'{indent}<group\n{indent}    android:rotation="{rot[0]}"\n{indent}    android:pivotX="{rot[1]}"\n'
                 f'{indent}    android:pivotY="{rot[2]}">\n' + p.replace("\n", "\n    ").replace(indent + "<path", indent + "    <path", 1)
                 + f"\n{indent}</group>")
        lines.append(p)
    return "\n".join(lines)


def write(name, text):
    (OUT / name).write_bytes(text.encode("utf-8"))


def main():
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    for action, sym in ACTIONS.items():
        m = re.search(rf'<symbol id="i-{sym}" viewBox="0 0 24 24">(.*?)</symbol>', html)
        items = shapes(m.group(1))
        head = f"<!-- 4.16: {action} (index.html's i-{sym}), made by tools/make-action-icons.py -->\n"
        write(f"ic_act_{action}.xml", '<?xml version="1.0" encoding="utf-8"?>\n' + head +
              '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="24dp"\n'
              '    android:height="24dp"\n    android:viewportWidth="24"\n    android:viewportHeight="24">\n'
              + paths(items, "#FFFFFFFF", "    ") + "\n</vector>\n")
        write(f"ic_sc_{action}_fg.xml", '<?xml version="1.0" encoding="utf-8"?>\n' + head +
              '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="108dp"\n'
              '    android:height="108dp"\n    android:viewportWidth="108"\n    android:viewportHeight="108">\n'
              '    <group\n        android:scaleX="2"\n        android:scaleY="2"\n        android:translateX="30"\n'
              '        android:translateY="30">\n' + paths(items, ACCENT, "        ") + "\n    </group>\n</vector>\n")
        write(f"ic_sc_{action}.xml", '<?xml version="1.0" encoding="utf-8"?>\n' + head +
              '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
              '    <background android:drawable="@color/bg" />\n'
              f'    <foreground android:drawable="@drawable/ic_sc_{action}_fg" />\n</adaptive-icon>\n')
    for name, sym in LINES.items():
        m = re.search(rf'<symbol id="i-{sym}" viewBox="0 0 24 24">(.*?)</symbol>', html)
        write(f"{name}.xml", '<?xml version="1.0" encoding="utf-8"?>\n'
              f"<!-- 4.16: a widget's icon (index.html's i-{sym}), made by tools/make-action-icons.py -->\n"
              '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="24dp"\n'
              '    android:height="24dp"\n    android:viewportWidth="24"\n    android:viewportHeight="24">\n'
              + paths(shapes(m.group(1)), "#FFFFFFFF", "    ") + "\n</vector>\n")
    print(f"{len(ACTIONS) * 3 + len(LINES)} files in {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
