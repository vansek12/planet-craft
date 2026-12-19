"""Write a breakdown to the job summary. Includes published prereleases like the badge."""
import re
from announce import API, request


def report():
    totals = [0, 0]
    print("### Windows installers\n\nRelease | EXE | MSI\n---|---:|---:")
    page = 1
    while True:
        batch = request(f"{API}/releases?per_page=100&page={page}")
        for r in batch:
            if r["draft"]:
                continue
            assets = r["assets"]
            if len(assets) >= 30:
                assets = []
                for i in range(1, 1000):
                    part = request(f"{API}/releases/{r['id']}/assets?per_page=100&page={i}")
                    assets.extend(part)
                    if len(part) < 100:
                        break
            values = [sum(a["download_count"] for a in assets if a["name"].lower().endswith(ext))
                      for ext in (".exe", ".msi")]
            totals = [a + b for a, b in zip(totals, values)]
            print(re.sub(r"[^a-zA-Z0-9._+-]", "", r["tag_name"]), *values, sep=" | ")
        if len(batch) < 100:
            break
        page += 1
    print("Total", *totals, sep=" | ")
    print(f"\nAll installers: {sum(totals)}")


if __name__ == "__main__":
    report()
