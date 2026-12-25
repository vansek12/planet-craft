"""One source of truth for the installer badge and per-release statistics."""
import argparse
import json
from pathlib import Path
import re
from announce import API, pages


def collect():
    rows = []
    for r in pages(API + "/releases"):
        if r["draft"]:
            continue
        assets = list(pages(f"{API}/releases/{int(r['id'])}/assets"))
        values = tuple(sum(a["download_count"] for a in assets
                           if a["name"].lower().endswith(ext)) for ext in (".exe", ".msi"))
        if any(type(n) is not int or n < 0 for n in values):
            raise ValueError("Invalid installer totals")
        tag = re.sub(r"[^a-zA-Z0-9._+-]", "", r["tag_name"])
        rows.append((tag, *values))
    return rows


def report(rows=None):
    rows = collect() if rows is None else rows
    totals = [sum(row[i] for row in rows) for i in (1, 2)]
    print("### Windows installers\n\nRelease | EXE | MSI\n---|---:|---:")
    for row in rows:
        print(*row, sep=" | ")
    print("Total", *totals, sep=" | ")
    print(f"\nAll installers: {sum(totals)}")
    return sum(totals)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--badge", type=Path, help="Explicitly write the existing badge output")
    args = parser.parse_args()
    total = report()
    if args.badge:
        args.badge.parent.mkdir(parents=True, exist_ok=True)
        args.badge.write_text(json.dumps({"schemaVersion": 1, "label": "installer downloads",
                                          "message": str(total), "color": "2ecc71"}, indent=2) + "\n",
                              encoding="utf-8")


if __name__ == "__main__":
    main()
