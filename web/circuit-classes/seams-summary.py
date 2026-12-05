"""Gathers the seam and tail runs of one rule into the catalogue file and prints the tables of docs/SEAMS_AND_TAILS.md.

    python3 circuit-classes/seams-summary.py 023468

Reads circuit-classes/data/seams/{kinds,straddlers,lines}-<rule>.json and the Foundations sweep
(circuit-classes/data/foundations/hex-<rule>/<combo>.json, for the exact tails' shares); writes
public/data/foundations/hex-<rule>/seams-tails.json.
"""
import collections
import json
import sys

rule = sys.argv[1] if len(sys.argv) > 1 else "023468"
base = "circuit-classes/data/seams"
kinds = json.load(open(f"{base}/kinds-{rule}.json"))
strad = {c["combo"]: c for c in json.load(open(f"{base}/straddlers-{rule}.json"))["combos"]}
try:
    lines = {c["combo"]: c for c in json.load(open(f"{base}/lines-{rule}.json"))["combos"]}
except FileNotFoundError:
    lines = {}

out = []
words = collections.Counter()
fam_kinds = collections.Counter()
unborn = []
per_combo_words = collections.Counter()
star_open = collections.defaultdict(collections.Counter)
star_growth = collections.defaultdict(list)
for combo in sorted(strad):
    s = strad[combo]
    sweep = json.load(open(f"circuit-classes/data/foundations/hex-{rule}/{combo}.json"))
    tails = sweep["shares"]["tails"]
    roots = {c["id"]: c for c in sweep["closings"]}
    families = set()
    patches = []
    for p in s["patches"]:
        circuits = []
        for c in p["circuits"]:
            fam = c["family"]
            if c["born"] is None:
                unborn.append((combo, p["patch"], c["length"]))
            else:
                families.add((fam["root"], fam["length"], fam["level"], fam["kind"]))
            circuits.append(c)
        entry = {"patch": p["patch"], "level": p["level"], "circuits": circuits}
        if "near" in p:
            entry["near"] = p["near"]
            top = max(p["near"], key=int)
            star_open[p["patch"]][p["near"][top]["open"]] += 1
            prev = p["near"][str(int(top) - 1)]
            if p["near"][top]["open"] and prev["longest"]:
                star_growth[p["patch"]].append(p["near"][top]["longest"] / prev["longest"])
        patches.append(entry)
    per_combo_words[len(families)] += 1
    for f in families:
        fam_kinds[f[3]] += 1
    line = lines.get(combo)
    out.append({
        "combo": combo,
        "tails": {"exact": tails, "level": len(tails) - 1, "ratio": tails[-1] / tails[-2] if tails[-2] else None},
        "straddling": {"patchLevel": s["patchLevel"], "wordLevel": s["wordLevel"], "families": sorted([{"root": f[0], "length": f[1], "level": f[2], "kind": f[3]} for f in families], key=lambda x: x["length"]), "patches": patches},
        "lines": line["levels"] if line else None,
    })

json.dump({
    "rule": rule,
    "note": "Infinite walls and vertex stars (rule-independent), circuits straddling them per combination with their families, strands kept open near each star, certified infinite lines, and the exact tails' shares. docs/SEAMS_AND_TAILS.md.",
    "walls": kinds["walls"],
    "corners": kinds["corners"],
    "stars": kinds["stars"],
    "combos": out,
}, open(f"public/data/foundations/hex-{rule}/seams-tails.json", "w"), separators=(",", ":"))

print(f"combinations: {len(out)}")
print(f"straddling words not born by the word level: {len(unborn)}")
for u in unborn[:20]:
    print("  ", u)
print("families straddling, per combination:", dict(sorted(per_combo_words.items())))
print("their kinds:", dict(fam_kinds))
for k in sorted(star_open):
    g = star_growth[k]
    print(f"{k}: open near strands at the top level -> combinations {dict(sorted(star_open[k].items()))}; growth of the longest, top over the level below: "
          + (f"{min(g):.3f} to {max(g):.3f} (median {sorted(g)[len(g)//2]:.3f})" if g else "none"))
if lines:
    print("lines at the top:", collections.Counter(c["levels"][-1]["arcs"] > 0 for c in lines.values()))
