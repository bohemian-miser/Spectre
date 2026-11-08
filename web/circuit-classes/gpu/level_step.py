"""`period.ts`'s level step in flat arrays, on the CPU (numba) or a CUDA GPU.

Every type's border at level n + 1 is made from the borders at level n with the substitution
alone, and the circuits closing at n + 1 are listed as they are born. A child crossing is a slot
and a position on the child's border; which crossing of the parent's border or of the glued
partner edge it meets is arithmetic on small per-parent tables (`Parent`), so the only large
arrays are the borders themselves:

- routes: one walk per parent border position: enter the child, take its mate, cross the weld
  or leave by the parent's border. The exit and the chords summed are the new border.
- births: one walk per welded child crossing no route met. The walk that closes is reported by
  the thread whose start is the least crossing on it, with its tiles (chords summed), the slots
  it enters (its family) and its length in child crossings.

    python3 level_step.py check <export.json> [--backend cpu|sim]
    python3 level_step.py run <export.json> --to 13 [--backend cpu|gpu] [--from-level 8]

<export.json> comes from `export-step.ts`. `check` compares every level the export holds
with `period.ts`'s borders and circuits; `run` steps from the export's last level (or level 0)
and writes each level's births to `<export>-births.json`.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

import numpy as np

BORDER, WELDED = 0, 1


# --------------------------------------------------------------------------- state and tables

class State:
    """Every type's border at one level: crossings per edge, mate and chords by position."""

    def __init__(self, per_edge: list[list[int]], mates: list[np.ndarray], chords: list[np.ndarray]):
        self.per_edge = np.array(per_edge, dtype=np.int64)                      # [type, edge]
        self.pre = np.zeros((len(per_edge), 7), dtype=np.int64)                 # [type, edge + 1]
        self.pre[:, 1:] = np.cumsum(self.per_edge, axis=1)
        self.type_base = np.zeros(len(per_edge) + 1, dtype=np.int64)
        self.type_base[1:] = np.cumsum(self.pre[:, 6])
        self.mate = mates if isinstance(mates, np.ndarray) else np.concatenate(mates).astype(np.int32)
        self.chords = chords if isinstance(chords, np.ndarray) else np.concatenate(chords).astype(np.int64)

    def border(self, t: int) -> tuple[np.ndarray, np.ndarray]:
        a, b = self.type_base[t], self.type_base[t + 1]
        return self.mate[a:b], self.chords[a:b]

    @property
    def crossings(self) -> int:
        return int(self.type_base[-1])


class Counts:
    """Crossings per edge of every type at one level, without the borders."""

    def __init__(self, per_edge):
        self.per_edge = np.array(per_edge, dtype=np.int64)
        self.pre = np.zeros((len(per_edge), 7), dtype=np.int64)
        self.pre[:, 1:] = np.cumsum(self.per_edge, axis=1)


def counts_at(sub: dict, level: int, start: int = 0, per_edge=None) -> Counts:
    """Crossings per edge at `level`, by the substitution from `start` (level 0 or a known level's)."""
    c = Counts(per_edge if per_edge is not None else [sub["base"][t]["perEdge"] for t in sub["types"]])
    for _ in range(start, level):
        c = Counts([Parent(t, sub, c).per_edge for t in range(len(sub["types"]))])
    return c


def spilled(sub: dict, level: int, folder: Path) -> "State":
    """A level kept with --spill: mate.npy and chords.npy in `folder`, memory-mapped."""
    s = State(counts_at(sub, level).per_edge.tolist(), np.load(folder / "mate.npy", mmap_mode="r"),
              np.load(folder / "chords.npy", mmap_mode="r"))
    if s.crossings != s.mate.size:
        raise SystemExit(f"{folder} holds {s.mate.size:,} crossings; level {level} has {s.crossings:,}")
    return s


class Parent:
    """How a parent type is made of its children at any level, given the children's crossings per edge."""

    def __init__(self, t: int, sub: dict, prev: State):
        self.kid = np.array(sub["childType"][t], dtype=np.int64)               # [slot] -> type or -1
        lens = np.array([prev.pre[k, 6] if k >= 0 else 0 for k in self.kid], dtype=np.int64)
        self.base = np.zeros(9, dtype=np.int64)
        self.base[1:] = np.cumsum(lens)
        self.kind = np.full((8, 6), -1, dtype=np.int64)
        self.at = np.zeros((8, 6), dtype=np.int64)       # border: parent position where the part starts
        self.part_s = np.zeros((8, 6), dtype=np.int64)   # welded: the partner edge
        self.part_e = np.zeros((8, 6), dtype=np.int64)
        for (sa, ea), (sb, eb) in sub["glued"][t]:
            na, nb = prev.per_edge[self.kid[sa], ea], prev.per_edge[self.kid[sb], eb]
            if na != nb:
                raise ValueError(f"type {t} glues {na} crossings to {nb}")
            self.kind[sa, ea] = self.kind[sb, eb] = WELDED
            self.part_s[sa, ea], self.part_e[sa, ea] = sb, eb
            self.part_s[sb, eb], self.part_e[sb, eb] = sa, ea
        rows, p = [], 0
        self.per_edge = []
        for j in range(6):
            m = 0
            for s, e in sub["edgeParts"][t][j]:
                n = int(prev.per_edge[self.kid[s], e])
                self.kind[s, e], self.at[s, e] = BORDER, p
                rows.append((s, e, p, n))
                p += n
                m += n
            self.per_edge.append(m)
        self.parts = np.array(rows, dtype=np.int64).reshape(-1, 4)   # slot, edge, start, count
        self.size = p
        if self.size + 2 * sum(int(prev.per_edge[self.kid[s], e]) for (s, e), _ in sub["glued"][t]) != self.base[8]:
            raise ValueError(f"type {t}: the border and the welds miss child crossings")


# --------------------------------------------------------------------------- walks
# Plain Python bodies, compiled twice: by numba for the CPU and by numba.cuda as device functions.

def _route(p, store, kid, base, kind, at, part_s, part_e, parts, pre, type_base, mate, chords, seen, new_mate, new_chords):
    k = 0
    while parts[k, 2] + parts[k, 3] <= p:
        k += 1
    s = parts[k, 0]
    e = parts[k, 1]
    pos = pre[kid[s], e] + parts[k, 3] - 1 - (p - parts[k, 2])   # a child edge meets the parent reversed
    n = 0
    while True:
        kt = kid[s]
        seen[base[s] + pos] = 1
        out = mate[type_base[kt] + pos]
        if store:
            n += chords[type_base[kt] + pos]
        seen[base[s] + out] = 1
        e = 0
        while pre[kt, e + 1] <= out:
            e += 1
        back = pre[kt, e + 1] - 1 - out                               # from the far end of the edge
        if kind[s, e] == 0:
            if store:
                new_mate[p] = at[s, e] + back
                new_chords[p] = n
            return
        s2 = part_s[s, e]
        pos = pre[kid[s2], part_e[s, e]] + back                       # glued edges meet in reverse order
        s = s2


def _lead(g, kid, base, kind, part_s, part_e, pre, type_base, mate, seen):
    """1 if g is the least crossing of a circuit no route met, else 0."""
    if seen[g] != 0:
        return 0
    s = 0
    while base[s + 1] <= g:
        s += 1
    pos = g - base[s]
    while True:
        kt = kid[s]
        if base[s] + pos < g:
            return 0
        out = mate[type_base[kt] + pos]
        if base[s] + out < g:
            return 0
        e = 0
        while pre[kt, e + 1] <= out:
            e += 1
        if kind[s, e] != 1:
            return 0
        s2 = part_s[s, e]
        pos = pre[kid[s2], part_e[s, e]] + pre[kt, e + 1] - 1 - out
        s = s2
        if base[s] + pos == g:
            return 1


def _circuit(i, starts, kid, base, part_s, part_e, pre, type_base, mate, chords, tiles, slots, length):
    g = starts[i]
    s = 0
    while base[s + 1] <= g:
        s += 1
    pos = g - base[s]
    n = 0
    m = 0
    L = 0
    while True:
        kt = kid[s]
        out = mate[type_base[kt] + pos]
        n += chords[type_base[kt] + pos]
        m |= 1 << s
        L += 1
        e = 0
        while pre[kt, e + 1] <= out:
            e += 1
        s2 = part_s[s, e]
        pos = pre[kid[s2], part_e[s, e]] + pre[kt, e + 1] - 1 - out
        s = s2
        if base[s] + pos == g:
            break
    tiles[i] = n
    slots[i] = m
    length[i] = L


# --------------------------------------------------------------------------- backends

class CPU:
    def __init__(self):
        import numba
        route, lead, circuit = (numba.njit(f) for f in (_route, _lead, _circuit))

        @numba.njit(parallel=True)
        def routes(size, store, kid, base, kind, at, ps, pe, parts, pre, tb, mate, chords, seen, nm, nc):
            for p in numba.prange(size):
                route(p, store, kid, base, kind, at, ps, pe, parts, pre, tb, mate, chords, seen, nm, nc)

        @numba.njit(parallel=True)
        def leads(n, kid, base, kind, ps, pe, pre, tb, mate, seen, flag):
            for g in numba.prange(n):
                flag[g] = lead(g, kid, base, kind, ps, pe, pre, tb, mate, seen)

        @numba.njit(parallel=True)
        def circuits(starts, kid, base, ps, pe, pre, tb, mate, chords, tiles, slots, length):
            for i in numba.prange(starts.size):
                circuit(i, starts, kid, base, ps, pe, pre, tb, mate, chords, tiles, slots, length)

        self.routes, self.leads, self.circuits = routes, leads, circuits

    def step(self, prev: State, P: Parent, out=None):
        """Births of P's type; with `out` = (mate, chords) slices, its new border is written there too."""
        seen = np.zeros(P.base[8], dtype=np.uint8)
        store = out is not None
        nm, nc = out if store else (np.zeros(1, dtype=np.int32), np.zeros(1, dtype=np.int64))
        args = (P.kid, P.base, P.kind)
        self.routes(P.size, store, *args, P.at, P.part_s, P.part_e, P.parts, prev.pre, prev.type_base,
                    prev.mate, prev.chords, seen, nm, nc)
        flag = np.zeros(P.base[8], dtype=np.uint8)
        self.leads(P.base[8], *args, P.part_s, P.part_e, prev.pre, prev.type_base, prev.mate, seen, flag)
        starts = np.flatnonzero(flag).astype(np.int64)
        tiles, slots, length = (np.zeros(starts.size, dtype=np.int64) for _ in range(3))
        self.circuits(starts, P.kid, P.base, P.part_s, P.part_e, prev.pre, prev.type_base,
                      prev.mate, prev.chords, tiles, slots, length)
        return np.stack([tiles, slots, length, starts], axis=1)


class GPU:
    """numba.cuda kernels; with NUMBA_ENABLE_CUDASIM=1 the same kernels run in the simulator."""

    def __init__(self):
        global cuda   # the simulator swaps in its own `cuda` through the kernels' globals
        from numba import cuda
        self.cuda = cuda
        route, lead, circuit = (cuda.jit(device=True)(f) for f in (_route, _lead, _circuit))

        @cuda.jit
        def routes(size, store, kid, base, kind, at, ps, pe, parts, pre, tb, mate, chords, seen, nm, nc):
            for p in range(cuda.grid(1), size, cuda.gridsize(1)):
                route(p, store, kid, base, kind, at, ps, pe, parts, pre, tb, mate, chords, seen, nm, nc)

        @cuda.jit
        def leads(n, kid, base, kind, ps, pe, pre, tb, mate, seen, flag):
            for g in range(cuda.grid(1), n, cuda.gridsize(1)):
                flag[g] = lead(g, kid, base, kind, ps, pe, pre, tb, mate, seen)

        @cuda.jit
        def circuits(starts, kid, base, ps, pe, pre, tb, mate, chords, tiles, slots, length):
            for i in range(cuda.grid(1), starts.size, cuda.gridsize(1)):
                circuit(i, starts, kid, base, ps, pe, pre, tb, mate, chords, tiles, slots, length)

        self.routes, self.leads, self.circuits = routes, leads, circuits
        self.on = None   # (State, device mate, device chords or None): the previous level, uploaded once

    def step(self, prev: State, P: Parent, out=None):
        cuda = self.cuda
        store = out is not None
        if self.on is None or self.on[0] is not prev:
            self.on = None
            # A run's top level reads chords only for the circuits, so they stay on the host until then.
            self.on = (prev, cuda.to_device(prev.mate), cuda.to_device(prev.chords) if store else None)
        _, mate, chords = self.on
        grid, block = 1024, 256
        if os.environ.get("NUMBA_ENABLE_CUDASIM") == "1":
            grid, block = 1, 64
        d = {k: cuda.to_device(v) for k, v in dict(kid=P.kid, base=P.base, kind=P.kind, at=P.at, ps=P.part_s,
                                                  pe=P.part_e, parts=P.parts, pre=prev.pre, tb=prev.type_base).items()}
        seen = cuda.to_device(np.zeros(P.base[8], dtype=np.uint8))
        if store:
            nm = cuda.device_array(P.size, dtype=np.int32)
            nc = cuda.device_array(P.size, dtype=np.int64)
        else:
            nm, nc = cuda.device_array(1, dtype=np.int32), cuda.device_array(1, dtype=np.int64)
        self.routes[grid, block](P.size, store, d["kid"], d["base"], d["kind"], d["at"], d["ps"], d["pe"],
                                 d["parts"], d["pre"], d["tb"], mate, chords if store else nc, seen, nm, nc)
        if store:
            nm.copy_to_host(out[0])
            nc.copy_to_host(out[1])
        del nm, nc
        flag = cuda.to_device(np.zeros(P.base[8], dtype=np.uint8))
        self.leads[grid, block](P.base[8], d["kid"], d["base"], d["kind"], d["ps"], d["pe"], d["pre"], d["tb"],
                                mate, seen, flag)
        del seen
        starts = np.flatnonzero(flag.copy_to_host()).astype(np.int64)
        del flag
        res = [cuda.device_array(max(1, starts.size), dtype=np.int64) for _ in range(3)]
        if starts.size:
            ch = chords if store else cuda.to_device(prev.chords)
            self.circuits[grid, block](cuda.to_device(starts), d["kid"], d["base"], d["ps"], d["pe"], d["pre"],
                                       d["tb"], mate, ch, *res)
            del ch
        tiles, slots, length = (o.copy_to_host()[:starts.size] for o in res)
        return np.stack([tiles, slots, length, starts], axis=1)


# --------------------------------------------------------------------------- driver

def load(path: Path) -> dict:
    return json.loads(path.read_text())


def state_of(sub: dict, border: dict) -> State:
    ts = sub["types"]
    return State([border[t]["perEdge"] for t in ts], [np.array(border[t]["mate"]) for t in ts],
                 [np.array(border[t]["chords"]) for t in ts])


def step(prev: State, sub: dict, backend, keep: bool = True, spill: Path | None = None):
    """The next level's borders (None when not kept: the top level of a run) and each type's births.

    Kept borders go straight into one array per field; with `spill`, those are files there
    (np.memmap), so a level larger than host memory can be kept."""
    parents = [Parent(t, sub, prev) for t in range(len(sub["types"]))]
    total = sum(P.size for P in parents)
    mate = chords = None
    if keep:
        if spill:
            spill.mkdir(parents=True, exist_ok=True)
            mate = np.lib.format.open_memmap(spill / "mate.npy", mode="w+", dtype=np.int32, shape=(total,))
            chords = np.lib.format.open_memmap(spill / "chords.npy", mode="w+", dtype=np.int64, shape=(total,))
        else:
            mate, chords = np.empty(total, dtype=np.int32), np.empty(total, dtype=np.int64)
    births, at = [], 0
    for P in parents:
        out = (mate[at:at + P.size], chords[at:at + P.size]) if keep else None
        births.append(backend.step(prev, P, out))
        at += P.size
    return (State([P.per_edge for P in parents], mate, chords) if keep else None), births


def tally(b: np.ndarray) -> dict[str, int]:
    """Circuits born in one type, by tiles: how many of each."""
    x, c = np.unique(b[:, 0], return_counts=True)
    return {str(int(k)): int(n) for k, n in zip(x, c)}


def family(mask: int) -> str:
    return "".join(str(s) for s in range(8) if mask >> s & 1)


def make_backend(name: str):
    if name == "sim":
        os.environ["NUMBA_ENABLE_CUDASIM"] = "1"
        return GPU()
    return GPU() if name == "gpu" else CPU()


def cmd_check(a) -> int:
    sub = load(a.export)
    backend = make_backend(a.backend)
    s = state_of(sub, sub["base"])
    bad = 0
    for lv in sub["levels"][: a.levels]:
        t0 = time.time()
        s, births = step(s, sub, backend)
        want = state_of(sub, lv["border"])
        same = (np.array_equal(s.per_edge, want.per_edge) and np.array_equal(s.mate, want.mate)
                and np.array_equal(s.chords, want.chords))
        circ = all(sorted(map(tuple, b[:, :3].tolist())) == sorted(map(tuple, lv["circuits"][t]))
                   for b, t in zip(births, sub["types"]))
        bad += not (same and circ)
        print(f"level {lv['level']}: {s.crossings:>10,} crossings  borders {'equal' if same else 'DIFFER'}"
              f"  circuits {'equal' if circ else 'DIFFER'}  ({sum(len(b) for b in births)} born, {time.time() - t0:.1f} s)")
    print("all levels agree with period.ts" if not bad else f"{bad} level(s) differ")
    return 1 if bad else 0


def cmd_run(a) -> int:
    sub = load(a.export)
    backend = make_backend(a.backend)
    known = {lv["level"]: lv for lv in sub["levels"]}
    start = a.from_level if a.from_level is not None else max(known, default=0)
    if a.from_dir:
        s = spilled(sub, start, a.from_dir)
    else:
        s = state_of(sub, known[start]["border"] if start else sub["base"])
    seen = {c[0] for lv in sub["levels"] if lv["level"] <= start for cs in lv["circuits"].values() for c in cs}
    out_path = a.out or a.export.with_name(a.export.stem + "-births.json")
    found = json.loads(out_path.read_text()) if out_path.exists() else {}
    seen |= {x for k, v in found.items() if int(k) <= start for x in v.get("tiles", [])}
    for n in range(start + 1, a.to + 1):
        t0 = time.time()
        crossings = s.crossings
        spill = a.spill / f"level{n}" if a.spill and crossings * 4.3 > 1e9 else None
        s, births = step(s, sub, backend, keep=n < a.to, spill=spill)
        tiles = np.unique(np.concatenate([b[:, 0] for b in births]))
        fresh = [int(x) for x in tiles if int(x) not in seen]
        new = {}
        for t, b in enumerate(births):
            for x in fresh:
                for m, L in {(int(m), int(L)) for m, L in b[b[:, 0] == x][:, 1:3]}:
                    new.setdefault(x, set()).add((sub["types"][t], family(m), L))
        seen |= {int(x) for x in tiles}
        total = sum(len(b) for b in births)
        found[str(n)] = {"births": total, "tiles": [int(x) for x in tiles],
                         "new": {str(x): sorted(map(list, v)) for x, v in sorted(new.items())},
                         "count": {sub["types"][t]: tally(b) for t, b in enumerate(births)}}
        out_path.write_text(json.dumps(found, indent=1))
        print(f"level {n}: from {crossings:,} crossings, {total:,} born in {time.time() - t0:.0f} s, "
              f"{len(tiles)} tile counts; new: "
              + ("; ".join(f"{x:,} (length {', '.join(sorted({f'{L:,}' for _, _, L in v}))};"
                           f" slots {' '.join(sorted({f for _, f, _ in v}))})" for x, v in sorted(new.items())) or "none"),
              flush=True)
    print(f"wrote {out_path}")
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("check", help="compare with period.ts on every level of the export")
    p.add_argument("export", type=Path)
    p.add_argument("--backend", choices=["cpu", "sim", "gpu"], default="cpu")
    p.add_argument("--levels", type=int, default=99, help="check only the first N levels")
    p = sub.add_parser("run", help="step up to a level, writing the births of each")
    p.add_argument("export", type=Path)
    p.add_argument("--to", type=int, required=True)
    p.add_argument("--backend", choices=["cpu", "sim", "gpu"], default="gpu")
    p.add_argument("--from-level", type=int, help="start from this level of the export (default: its last)")
    p.add_argument("--out", type=Path)
    p.add_argument("--spill", type=Path, help="keep levels above 1e9 crossings in memory-mapped files here")
    p.add_argument("--from-dir", type=Path, help="start from --from-level's borders kept with --spill in this folder")
    a = ap.parse_args(argv)
    return cmd_check(a) if a.cmd == "check" else cmd_run(a)


if __name__ == "__main__":
    sys.exit(main())
