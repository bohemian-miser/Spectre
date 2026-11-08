"""The open routes of a level (border to border, not yet closed) by size, and level L against L - 2.

If what is still open at L is the harmonics growing, the routes at L are those at L - 2 grown: as
many times more as the borders grow, (2 + sqrt 5)^2 a two-level step, each `--ratio` times the tiles.
`curve` writes, per type, the share of open tiles on routes of more than x tiles on a log grid of x;
`plot` draws level L with its sizes divided by the ratio over level L - 2 and prints the largest gap.

    python3 open_routes.py curve <export.json> <level> [--spill-dir DIR] > curve-<level>.json
    python3 open_routes.py plot out.png curve-11.json:curve-9.json curve-13.json:curve-11.json [--type Delta]

Without --spill-dir, `curve` steps on the CPU from the export (level 11 fits on a Pi; 12 does not).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import level_step as LS  # noqa: E402


def cmd_curve(a) -> int:
    sub = LS.load(a.export)
    if a.spill_dir:
        s = LS.spilled(sub, a.level, a.spill_dir)
    else:
        s, be = LS.state_of(sub, sub["base"]), LS.CPU()
        for _ in range(a.level):
            s, _ = LS.step(s, sub, be)
    grid = np.logspace(0, 12, 241)
    out = {"rule": sub["rule"], "combo": sub["combo"], "level": a.level, "grid": grid.tolist(), "types": {}}
    for t, name in enumerate(sub["types"]):
        mate, ch = (np.asarray(x) for x in s.border(t))
        x = np.sort(ch[mate > np.arange(len(mate))])          # each route once
        c = np.concatenate([[0], np.cumsum(x, dtype=np.float64)])
        above = c[-1] - c[np.searchsorted(x, grid, side="right")]
        out["types"][name] = {"routes": int(len(x)), "tiles": float(c[-1]), "above": (above / c[-1]).tolist()}
    json.dump(out, sys.stdout)
    return 0


def cmd_plot(a) -> int:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    pairs = [[json.loads(Path(f).read_text()) for f in p.split(":")] for p in a.pairs]
    fig, axes = plt.subplots(1, len(pairs), figsize=(5.2 * len(pairs), 4.2), squeeze=False)
    for ax, (A, B) in zip(axes[0], pairs):
        g = np.array(A["grid"])
        hi, lo = np.array(A["types"][a.type]["above"]), np.array(B["types"][a.type]["above"])
        ax.plot(g / a.ratio, hi, lw=2, label=f"level {A['level']}, sizes ÷ {a.ratio:g}")
        ax.plot(g, lo, lw=1.4, ls="--", label=f"level {B['level']}")
        ax.set(xscale="log", xlim=(1, 1e9), ylim=(0, 1.02), xlabel="route size x (tiles)",
               ylabel="share of open tiles on routes > x", title=f"{A.get('combo', '')} {a.type}: {A['level']} against {B['level']}")
        ax.legend(loc="lower left", fontsize=8)
        ax.grid(alpha=.3)
        at = g / a.ratio >= 1
        gap = np.abs(hi - np.interp(np.log(g / a.ratio), np.log(g), lo))[at].max()
        n = A["types"][a.type]["routes"] / B["types"][a.type]["routes"]
        print(f"{A['level']} against {B['level']}: largest gap {gap:.3f}, routes ×{n:.4f}")
    plt.tight_layout()
    plt.savefig(a.out, dpi=110)
    print(f"wrote {a.out}")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("curve", help="share of open tiles on routes above each size, per type, as JSON")
    p.add_argument("export", type=Path)
    p.add_argument("level", type=int)
    p.add_argument("--spill-dir", type=Path, help="the level's borders from level_step.py --spill")
    p = sub.add_parser("plot", help="level L (sizes ÷ ratio) over level L - 2, one panel a pair")
    p.add_argument("out", type=Path)
    p.add_argument("pairs", nargs="+", help="curve-L.json:curve-(L-2).json")
    p.add_argument("--type", default="Delta")
    p.add_argument("--ratio", type=float, default=55.4408, help="tiles growth of a chain member over two levels")
    a = ap.parse_args(argv)
    return cmd_curve(a) if a.cmd == "curve" else cmd_plot(a)


if __name__ == "__main__":
    sys.exit(main())
