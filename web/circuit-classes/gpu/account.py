"""Every tile of a level-L supertile, accounted: on a circuit born at or below L (by tile count), or open
(on a strand still crossing the supertile's border). Exact, from the births counted per type and level.

    python3 account.py <export.json> <births.json>...   (level_step.py / family_walk.py output with "count")
"""
import json, sys
import numpy as np
sub = json.load(open(sys.argv[1]))
T = sub["types"]; nt = len(T); kids = sub["childType"]
count = {}
for f in sys.argv[2:]:
    for L, v in json.load(open(f)).items():
        if "count" in v and len(v["count"]) == nt:
            count[int(L)] = v["count"]
top = max(count)
assert sorted(count) == list(range(1, top + 1)), sorted(count)
# tiles per type at level 0: the base borders' chords, each route counted from both ends
N = np.array([sum(sub["base"][t]["chords"]) / 2 for t in T])
M = np.array([[sum(1 for k in kids[t] if k == u) for u in range(nt)] for t in range(nt)], dtype=float)
w, v = np.linalg.eig(M.T); f = np.abs(np.real(v[:, np.argmax(np.real(w))])); f /= f.sum()   # supertile type frequencies
closed = {}   # tiles x -> per type mass at the current level
for L in range(1, top + 1):
    N = M @ N
    closed = {x: M @ c for x, c in closed.items()}
    for t, name in enumerate(T):
        for x, n in count[L][name].items():
            closed.setdefault(int(x), np.zeros(nt))[t] += int(x) * n
    share = lambda c: float(f @ (c / N))
    op = 1 - sum(share(c) for c in closed.values())
    print(f"level {L:2d}: open {op:.5f}   " + "  ".join(f"{x:,}:{share(c):.4f}" for x, c in sorted(closed.items()) if share(c) >= 5e-4))
