"""The circuits born at a level inside a set of slots, with borders stored only up to a lower level.

`level_step.py` stores every border of a level to step to the next, so memory grows by 4.24 a
level. A circuit of family F (the slots it enters when it is born: the 87's 47, the 180's 147)
closes on the welds between F's slots alone, so its search needs only:

- walks started on those welds, dropped as soon as they reach the parent's border or a weld
  into a slot outside F;
- the mate of a child crossing, which above the stored level K is computed on demand: a route
  through a type at level L is the routes through its children at L - 1 joined at the welds,
  down to the borders stored at K (an explicit stack, one frame a level).

So memory is the borders at K whatever the level searched, and each level above K costs about
the mean route's children (2.9 for 023468 · 110000001) a mate.

    python3 family_walk.py check <export.json> [--backend cpu|sim]
    python3 family_walk.py run <export.json> --stored 12 --top 15 --slots 147 [--backend gpu]

`check` stores borders to a low level and compares the births of every slot set, and of 147,
with `period.ts`'s at each level the export holds. `run` steps borders up to --stored with
`level_step.py`, then lists the births inside --slots at each level from --stored + 1 to --top.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import level_step as LS  # noqa: E402

MAX_DEPTH = 16


class Counts:
    """Crossings per edge of every type at one level: all a virtual level needs."""

    def __init__(self, per_edge):
        self.per_edge = np.array(per_edge, dtype=np.int64)
        self.pre = np.zeros((len(per_edge), 7), dtype=np.int64)
        self.pre[:, 1:] = np.cumsum(self.per_edge, axis=1)


class Tables:
    """Per level L above the stored level K and per type: how it is made of its children at L - 1."""

    def __init__(self, sub: dict, stored: LS.State, K: int, top: int):
        nt = len(sub["types"])
        counts = {K: Counts(stored.per_edge)}
        parents = {}
        for L in range(K + 1, top + 1):
            parents[L] = [LS.Parent(t, sub, counts[L - 1]) for t in range(nt)]
            counts[L] = Counts([P.per_edge for P in parents[L]])
        mp = max(len(P.parts) for ps in parents.values() for P in ps) if parents else 1
        self.K, self.top = K, top
        self.kid = np.full((top + 1, nt, 8), -1, dtype=np.int64)
        self.kind = np.full((top + 1, nt, 8, 6), -1, dtype=np.int64)
        self.at, self.ps, self.pe = (np.zeros((top + 1, nt, 8, 6), dtype=np.int64) for _ in range(3))
        self.parts = np.zeros((top + 1, nt, mp, 4), dtype=np.int64)
        self.pre = np.zeros((top + 1, nt, 7), dtype=np.int64)
        for L, c in counts.items():
            self.pre[L] = c.pre
        for L, ps in parents.items():
            for t, P in enumerate(ps):
                self.kid[L, t], self.kind[L, t], self.at[L, t] = P.kid, P.kind, P.at
                self.ps[L, t], self.pe[L, t] = P.part_s, P.part_e
                self.parts[L, t, :len(P.parts)] = P.parts
                self.parts[L, t, len(P.parts):, 2] = 1 << 62   # padding never matches a position
        self.counts = counts

    def arrays(self):
        return self.kid, self.kind, self.at, self.ps, self.pe, self.parts, self.pre

    def starts(self, L: int, t: int, slots: int) -> np.ndarray:
        """The welds of type t at level L between two slots of `slots`: rows of slot, edge, first index, count."""
        rows, n = [], 0
        for s in range(8):
            if not slots >> s & 1 or self.kid[L, t, s] < 0:
                continue
            for e in range(6):
                if self.kind[L, t, s, e] == 1 and slots >> self.ps[L, t, s, e] & 1:
                    c = int(self.counts[L - 1].per_edge[self.kid[L, t, s], e])
                    if c:
                        rows.append((s, e, n, c))
                        n += c
        return np.array(rows, dtype=np.int64).reshape(-1, 4)


# --------------------------------------------------------------------------- walks (compiled for CPU and CUDA)

def _vmate(T, L, p, K, kid, kind, at, ps, pe, parts, pre, tb, mate, chords, stk):
    """Where a strand entering type T's level-L border at p leaves, and its chords on the way."""
    if L == K:
        return mate[tb[T] + p], chords[tb[T] + p]
    # frame d walks inside type stk[d, 0] at level L - d, at child crossing (slot stk[d, 1], position stk[d, 2])
    d = 0
    t = T
    lv = L
    q = p
    while True:
        k = 0
        while parts[lv, t, k, 2] + parts[lv, t, k, 3] <= q:
            k += 1
        s = parts[lv, t, k, 0]
        stk[d, 0] = t
        stk[d, 1] = s
        stk[d, 2] = pre[lv - 1, kid[lv, t, s], parts[lv, t, k, 1]] + parts[lv, t, k, 3] - 1 - (q - parts[lv, t, k, 2])
        stk[d, 3] = 0
        while True:
            lv = L - d
            t = stk[d, 0]
            s = stk[d, 1]
            kt = kid[lv, t, s]
            if lv - 1 > K:
                break                                    # descend: enter the child at its border
            out = mate[tb[kt] + stk[d, 2]]
            c = chords[tb[kt] + stk[d, 2]]
            while True:                                  # resolve the child's exit in frame d
                lv = L - d
                t = stk[d, 0]
                s = stk[d, 1]
                kt = kid[lv, t, s]
                stk[d, 3] += c
                e = 0
                while pre[lv - 1, kt, e + 1] <= out:
                    e += 1
                back = pre[lv - 1, kt, e + 1] - 1 - out
                if kind[lv, t, s, e] == 0:
                    if d == 0:
                        return at[lv, t, s, e] + back, stk[0, 3]
                    out = at[lv, t, s, e] + back
                    c = stk[d, 3]
                    d -= 1
                    continue
                s2 = ps[lv, t, s, e]
                stk[d, 1] = s2
                stk[d, 2] = pre[lv - 1, kid[lv, t, s2], pe[lv, t, s, e]] + back
                break
        d += 1
        lv = L - d
        q = stk[d - 1, 2]
        t = kid[lv + 1, stk[d - 1, 0], stk[d - 1, 1]]


def _family(i, mode, off, T, L, slots, K, starts, ids, kid, kind, at, ps, pe, parts, pre, tb, mate, chords, stk,
            flag, res):
    """mode 0: flag[i] = 1 if start off + i leads a circuit inside `slots`;
    mode 1: res[i] = tiles, slots and length of the circuit led by start ids[i]."""
    g = ids[i] if mode == 1 else off + i
    r = 0
    while starts[r, 2] + starts[r, 3] <= g:
        r += 1
    s = starts[r, 0]
    pos = pre[L - 1, kid[L, T, s], starts[r, 1]] + g - starts[r, 2]
    key0 = (s << 44) + pos
    n = 0
    m = 0
    length = 0
    while True:
        kt = kid[L, T, s]
        if mode == 0 and (s << 44) + pos < key0:
            if mode == 0:
                flag[i] = 0
            return
        out, c = _vmate_dev(kt, L - 1, pos, K, kid, kind, at, ps, pe, parts, pre, tb, mate, chords, stk)
        if mode == 0 and (s << 44) + out < key0:
            if mode == 0:
                flag[i] = 0
            return
        n += c
        m |= 1 << s
        length += 1
        e = 0
        while pre[L - 1, kt, e + 1] <= out:
            e += 1
        if kind[L, T, s, e] != 1 or not (slots >> ps[L, T, s, e]) & 1:
            if mode == 0:
                flag[i] = 0
            return
        s2 = ps[L, T, s, e]
        pos = pre[L - 1, kid[L, T, s2], pe[L, T, s, e]] + pre[L - 1, kt, e + 1] - 1 - out
        s = s2
        if (s << 44) + pos == key0:
            break
    if mode == 0:
        flag[i] = 1
    else:
        res[i, 0] = n
        res[i, 1] = m
        res[i, 2] = length


def _compile(jit, device_jit):
    """_family calls _vmate as _vmate_dev; bind it to the target's compiled _vmate."""
    g = dict(globals())
    g["_vmate_dev"] = device_jit(_vmate)
    fam = type(_family)(_family.__code__, g)
    return jit(fam)


class CPU:
    def __init__(self):
        import numba
        fam = _compile(numba.njit, numba.njit)

        @numba.njit(parallel=True)
        def walk(count, mode, off, T, L, slots, K, starts, ids, kid, kind, at, ps, pe, parts, pre, tb, mate, chords, flag, res):
            for i in numba.prange(count):
                stk = np.empty((16, 4), dtype=np.int64)
                fam(np.int64(i), mode, off, T, L, slots, K, starts, ids, kid, kind, at, ps, pe, parts, pre, tb, mate, chords,
                    stk, flag, res)

        self.walk = walk

    def births(self, tab: Tables, stored: LS.State, T: int, L: int, slots: int) -> np.ndarray:
        """Rows of tiles, slots, length and start index, one per circuit born inside `slots`."""
        starts = tab.starts(L, T, slots)
        count = int(starts[-1, 2] + starts[-1, 3]) if len(starts) else 0
        if not count:
            return np.zeros((0, 4), dtype=np.int64)
        rest = (*tab.arrays(), stored.type_base, stored.mate, stored.chords)
        none, flag = np.zeros(1, dtype=np.int64), np.zeros(count, dtype=np.uint8)
        self.walk(count, 0, 0, T, L, slots, tab.K, starts, none, *rest, flag, np.zeros((1, 3), dtype=np.int64))
        idx = np.flatnonzero(flag)
        res = np.zeros((idx.size, 3), dtype=np.int64)
        if idx.size:
            self.walk(idx.size, 1, 0, T, L, slots, tab.K, starts, idx, *rest, flag, res)
        return np.concatenate([res, idx[:, None]], axis=1)


class GPU:
    def __init__(self):
        global cuda   # the simulator swaps in its own `cuda` through the kernels' globals
        from numba import cuda
        self.cuda = cuda
        fam = _compile(cuda.jit(device=True), cuda.jit(device=True))

        @cuda.jit
        def walk(count, mode, off, T, L, slots, K, starts, ids, kid, kind, at, ps, pe, parts, pre, tb, mate, chords, flag, res):
            stk = cuda.local.array((16, 4), dtype=np.int64)
            for i in range(cuda.grid(1), count, cuda.gridsize(1)):
                fam(i, mode, off, T, L, slots, K, starts, ids, kid, kind, at, ps, pe, parts, pre, tb, mate, chords,
                    stk, flag, res)

        self.walk = walk
        self.on = None

    def births(self, tab: Tables, stored: LS.State, T: int, L: int, slots: int) -> np.ndarray:
        cuda = self.cuda
        if self.on is None or self.on[0] is not stored:
            self.on = None
            self.on = (stored, cuda.to_device(stored.type_base), cuda.to_device(stored.mate), cuda.to_device(stored.chords))
        _, tb, mate, chords = self.on
        if getattr(self, "tab", None) is not tab:
            self.tab, self.dtab = tab, [cuda.to_device(x) for x in tab.arrays()]
        grid, block = (1, 64) if os.environ.get("NUMBA_ENABLE_CUDASIM") == "1" else (2048, 128)
        starts = tab.starts(L, T, slots)
        count = int(starts[-1, 2] + starts[-1, 3]) if len(starts) else 0
        if not count:
            return np.zeros((0, 4), dtype=np.int64)
        dstarts = cuda.to_device(starts)
        none, dummy = cuda.to_device(np.zeros(1, dtype=np.int64)), cuda.device_array((1, 3), dtype=np.int64)
        batch = 1 << 28
        flag = cuda.device_array(min(count, batch), dtype=np.uint8)
        found = []
        for off in range(0, count, batch):
            n = min(batch, count - off)
            self.walk[grid, block](n, 0, off, T, L, slots, tab.K, dstarts, none, *self.dtab, tb, mate, chords, flag, dummy)
            found.append(off + np.flatnonzero(flag.copy_to_host()[:n]))
        del flag
        idx = np.concatenate(found)
        if not idx.size:
            return np.zeros((0, 4), dtype=np.int64)
        res = cuda.device_array((idx.size, 3), dtype=np.int64)
        self.walk[grid, block](idx.size, 1, 0, T, L, slots, tab.K, dstarts, cuda.to_device(idx),
                               *self.dtab, tb, mate, chords, cuda.device_array(1, dtype=np.uint8), res)
        return np.concatenate([res.copy_to_host(), idx[:, None]], axis=1)


# --------------------------------------------------------------------------- driver

def mask(slots: str) -> int:
    return sum(1 << int(c) for c in slots)


def make_backend(name: str):
    if name == "sim":
        os.environ["NUMBA_ENABLE_CUDASIM"] = "1"
        return GPU()
    return GPU() if name == "gpu" else CPU()


def cmd_check(a) -> int:
    """Store borders to K, search each level above with every slot set and with --slots; compare with period.ts."""
    sub = LS.load(a.export)
    backend = make_backend(a.backend)
    stored = LS.state_of(sub, sub["base"])
    step = LS.CPU()
    for _ in range(a.stored):
        stored, _ = LS.step(stored, sub, step)
    top = max(lv["level"] for lv in sub["levels"])
    if a.top:
        top = min(top, a.top)
    tab = Tables(sub, stored, a.stored, top)
    bad = 0
    for lv in sub["levels"]:
        L = lv["level"]
        if L <= a.stored or L > top:
            continue
        for slots in (255, mask(a.slots)):
            t0 = time.time()
            got, want = [], []
            for t, name in enumerate(sub["types"]):
                b = backend.births(tab, stored, t, L, slots)
                got += [(name, int(x), int(m), int(n)) for x, m, n, _ in b]
                want += [(name, x, m, n) for x, m, n in lv["circuits"][name] if m & ~slots == 0]
            ok = sorted(got) == sorted(want)
            bad += not ok
            print(f"level {L} (stored {a.stored}), slots {LS.family(slots):8s}: {len(got):6d} born,"
                  f" {'equal' if ok else f'DIFFER (want {len(want)})'} ({time.time() - t0:.1f} s)", flush=True)
    print("all agree with period.ts" if not bad else f"{bad} differ")
    return 1 if bad else 0


def cmd_run(a) -> int:
    sub = LS.load(a.export)
    backend = make_backend(a.backend)
    known = {lv["level"]: lv for lv in sub["levels"]}
    start = max(k for k in known if k <= a.stored)
    if a.stored_dir:
        # mate.npy and chords.npy as level_step.py --spill writes them; crossings per edge by the substitution
        counts = Counts([known[start]["border"][t]["perEdge"] for t in sub["types"]])
        for _ in range(start, a.stored):
            counts = Counts([LS.Parent(t, sub, counts).per_edge for t in range(len(sub["types"]))])
        stored = LS.State(counts.per_edge.tolist(), np.load(a.stored_dir / "mate.npy", mmap_mode="r"),
                          np.load(a.stored_dir / "chords.npy", mmap_mode="r"))
        if stored.crossings != stored.mate.size:
            raise SystemExit(f"{a.stored_dir} holds {stored.mate.size:,} crossings, level {a.stored} has {stored.crossings:,}")
    else:
        stored = LS.state_of(sub, known[start]["border"])
        step = LS.make_backend(a.backend)
        for n in range(start + 1, a.stored + 1):
            t0 = time.time()
            stored, _ = LS.step(stored, sub, step)
            print(f"stored level {n}: {stored.crossings:,} crossings ({time.time() - t0:.0f} s)", flush=True)
        del step
    tab = Tables(sub, stored, a.stored, a.top)
    slots = mask(a.slots)
    out_path = a.out or a.export.with_name(f"{a.export.stem}-slots{a.slots}.json")
    found = json.loads(out_path.read_text()) if out_path.exists() else {}
    for L in range(a.stored + 1, a.top + 1):
        t0 = time.time()
        rows = []
        for t, name in enumerate(sub["types"]):
            starts = tab.starts(L, t, slots)
            b = backend.births(tab, stored, t, L, slots)
            rows += [[name, int(x), LS.family(int(m)), int(n)] for x, m, n, _ in b]
            print(f"  level {L} {name}: {int(starts[:, 3].sum()) if len(starts) else 0:,} starts, {len(b)} born"
                  f" ({time.time() - t0:.0f} s)", flush=True)
        tiles = {}
        for name, x, f, n in rows:
            tiles.setdefault(x, set()).add((f, n))
        found[str(L)] = {"born": len(rows), "circuits": {str(x): sorted(map(list, v)) for x, v in sorted(tiles.items())}}
        out_path.write_text(json.dumps(found, indent=1))
        print(f"level {L}, slots {a.slots}: {len(rows):,} born in {time.time() - t0:.0f} s; tile counts: "
              + (", ".join(f"{x:,} ({'/'.join(sorted({f for f, _ in v}))})" for x, v in sorted(tiles.items())) or "none"),
              flush=True)
    print(f"wrote {out_path}")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("check", help="compare with period.ts on every level of the export above --stored")
    p.add_argument("export", type=Path)
    p.add_argument("--stored", type=int, default=4)
    p.add_argument("--top", type=int, help="check levels only up to this one")
    p.add_argument("--slots", default="147")
    p.add_argument("--backend", choices=["cpu", "sim", "gpu"], default="cpu")
    p = sub.add_parser("run", help="births inside --slots at each level above --stored, to --top")
    p.add_argument("export", type=Path)
    p.add_argument("--stored", type=int, required=True, help="level whose borders are stored (stepped from the export)")
    p.add_argument("--top", type=int, required=True)
    p.add_argument("--slots", default="147")
    p.add_argument("--backend", choices=["cpu", "sim", "gpu"], default="gpu")
    p.add_argument("--stored-dir", type=Path, help="load the stored level from level_step.py --spill files")
    p.add_argument("--out", type=Path)
    a = ap.parse_args(argv)
    return cmd_check(a) if a.cmd == "check" else cmd_run(a)


if __name__ == "__main__":
    sys.exit(main())
