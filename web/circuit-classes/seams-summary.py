"""Gathers the seam runs of one rule into the catalogue file and prints the tables of docs/SEAMS_AND_TAILS.md.

    python3 circuit-classes/seams-summary.py 023468

Reads circuit-classes/data/seams/{kinds,straddlers}-<rule>.json and the Foundations sweep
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
STARS = ["star Gamma-Pi-Xi", "star Phi-Phi-Phi", "star Psi-Psi-Psi"]

out = []
unborn = []
families_per_combo = collections.Counter()
family_kinds = collections.Counter()
straddling_words = 0
merged_straddlers = []
merged_born = collections.Counter()
merged_lengths = collections.Counter()
star_open = {s: collections.Counter() for s in STARS}
star_growth = {s: [] for s in STARS}
tails_rows = []
for combo in sorted(strad):
    s = strad[combo]
    sweep = json.load(open(f"circuit-classes/data/foundations/hex-{rule}/{combo}.json"))
    tails = sweep["shares"]["tails"]
    tails_rows.append((combo, tails[-2], tails[-1], tails[-1] / tails[-2]))
    families = {}
    words = set()
    for p in s["patches"]:
        for c in p["circuits"]:
            words.add((c["length"], c["born"]["level"] if c["born"] else None, c["family"]["root"] if c["family"] else None))
            if c["born"] is None:
                unborn.append((combo, p["patch"], c["length"]))
                continue
            if not c["born"]["own"]:
                merged_straddlers.append((combo, c["length"], c["born"]["level"]))
            f = c["family"]
            if f:
                families[f["root"]] = f
        if p["patch"] in star_open:
            near = p["near"]
            top = str(max(int(k) for k in near))
            star_open[p["patch"]][near[top]["open"]] += 1
            two = str(int(top) - 2)
            if near[top]["open"] and near[two]["longest"]:
                star_growth[p["patch"]].append((near[top]["longest"] / near[two]["longest"]) ** 0.5)
    straddling_words += len(words)
    families_per_combo[len(families)] += 1
    for f in families.values():
        family_kinds[f["kind"]] += 1
    merged_born[s["wordsNotNamed"]] += 1
    for m in s.get("merged", []):
        merged_lengths[(m["length"], m["level"])] += 1
    out.append({
        "combo": combo,
        "tails": {"exact": tails, "ratio": tails[-1] / tails[-2] if tails[-2] else None},
        "straddling": {
            "patchLevel": s["patchLevel"], "wordLevel": s["wordLevel"],
            "families": sorted(families.values(), key=lambda f: f["length"]),
            "patches": s["patches"],
        },
        "merged": s.get("merged", []),
        "wordsBorn": s["wordsBorn"],
    })

json.dump({
    "rule": rule,
    "note": "Infinite walls and vertex stars (the substitution's), circuits straddling them per combination with their families, words the sweep merges, strands open near each star, and the exact tails' shares. docs/SEAMS_AND_TAILS.md.",
    "walls": kinds["walls"],
    "corners": kinds["corners"],
    "stars": kinds["stars"],
    "combos": out,
}, open(f"public/data/foundations/hex-{rule}/seams-tails.json", "w"), separators=(",", ":"))

print(f"combinations: {len(out)}; distinct straddling words, summed over combinations: {straddling_words}")
print(f"straddling words not born by the word level: {len(unborn)}")
print(f"straddling words merged by the sweep: {len(merged_straddlers)} in {len({m[0] for m in merged_straddlers})} combinations; (length, level): {collections.Counter((m[1], m[2]) for m in merged_straddlers).most_common(8)}")
print("families met by straddlers, per combination:", dict(sorted(families_per_combo.items())), dict(family_kinds))
print("born words merged by the sweep, per combination:", dict(sorted(merged_born.items())))
print("  (length, level) of merged words:", merged_lengths.most_common(12))
for k in STARS:
    g = sorted(star_growth[k])
    print(f"{k}: open near strands at the top -> {dict(sorted(star_open[k].items()))}; growth a level of the longest (over two levels): "
          + (f"{g[0]:.3f} to {g[-1]:.3f}, median {g[len(g) // 2]:.3f}" if g else "none"))
tails_rows.sort(key=lambda r: -r[2])
print("| combination | tails(9) | tails(10) | ratio |")
for r in tails_rows[:10]:
    print(f"| {r[0]} | {r[1]:.3f} | {r[2]:.3f} | {r[3]:.3f} |")
b = [r[2] for r in tails_rows]
print("tails(10) range", min(b), max(b), "ratio range", min(r[3] for r in tails_rows), max(r[3] for r in tails_rows))
