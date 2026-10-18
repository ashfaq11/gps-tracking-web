#!/usr/bin/env python3
"""
Centre of an on-screen element, from a `uiautomator dump`, for the emulator
smoke test to tap: `ui_find.py dump.xml "Vehicles"` prints "x y".

Matches text or content-desc exactly, then ignoring case -- never as a
substring, so "Vehicles" cannot hit a sentence that mentions vehicles.
`--class android.widget.EditText --index 1` picks the second text field
instead; `--texts` prints every visible label, for the job log. Exits 1
when nothing matches.
"""

import re
import sys
import xml.etree.ElementTree as ET


def centre(node):
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds", "")))
    return (x1 + x2) // 2, (y1 + y2) // 2


def main(argv):
    nodes = [n for n in ET.parse(argv[1]).iter("node") if n.get("bounds")]
    if argv[2] == "--texts":
        labels = [n.get("text") or n.get("content-desc") for n in nodes]
        print(" | ".join(s.replace("\n", " ") for s in labels if s))
        return 0
    if argv[2] == "--class":
        cls, index = argv[3], int(argv[5]) if len(argv) > 5 else 0
        matches = [n for n in nodes if n.get("class") == cls]
        if len(matches) <= index:
            return 1
        print(*centre(matches[index]))
        return 0
    want = argv[2]
    labels = lambda n: [n.get("text") or "", n.get("content-desc") or ""]  # noqa: E731
    for test in (
        lambda s: s == want,
        lambda s: s.lower() == want.lower(),
    ):
        hits = [n for n in nodes if any(test(s) for s in labels(n) if s)]
        if hits:
            print(*centre(hits[0]))
            return 0
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
