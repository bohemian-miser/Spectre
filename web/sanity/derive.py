"""Derive p, settling level, Entry and Back to tile from the pairings printed by
pairings.ts, under two relations, and compare with repeating.json.

  hand:     same pairings and same level parity (the page's `same`)
  pairings: same pairings, level parity ignored

Usage: python3 derive.py <pairings.jsonl> <repeating.json> [--table]
"""
import json
import sys

TYPES = ['Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Phi', 'Psi']


def rel_eq(K, rel, a, b, T):
    if rel == 'hand' and (a - b) % 2:
        return False
    return K[a][T] == K[b][T]


def derive(K, rel):
    N = len(K) - 1
    for p in range(1, N + 1):
        if rel == 'hand' and p % 2:
            continue
        for n in range(0, N - p + 1):
            if all(rel_eq(K, rel, n, n + p, T) for T in TYPES):
                # borders at n equal those at n + p: periodic from n on, forever
                entry = []
                for T in TYPES:
                    e = n
                    while e - 1 >= 0 and rel_eq(K, rel, e - 1, e - 1 + p, T):
                        e -= 1
                    entry.append(e)
                back_from_n = []  # first L in [n, n + p) matching level 0 (L >= 1)
                back_shown = []   # first L in [n + p, n + 2p), the levels the page draws
                for T in TYPES:
                    lo = max(n, 1)
                    back_from_n.append(next((L for L in range(lo, lo + p) if rel_eq(K, rel, L, 0, T)), None))
                    back_shown.append(next((L for L in range(n + p, n + 2 * p) if rel_eq(K, rel, L, 0, T)), None))
                return {'p': p, 'n': n, 's_page': n + p, 'entry': entry, 'back_from_n': back_from_n, 'back_shown': back_shown}
    return None


def main():
    lines = [json.loads(l) for l in open(sys.argv[1])]
    data = json.load(open(sys.argv[2]))
    table = '--table' in sys.argv
    rows = {(r['rule'], x['combo']): x for r in data['rules'] for x in r['rows']}
    for d in lines:
        K = d['levels']
        x = rows[(d['rule'], d['combo'])]
        print(f"== {d['rule']} {d['combo']} (walk problems: {len(d['problems'])})")
        if table:
            for L, row in enumerate(K):
                print(f"  L{L}: " + ' / '.join(f"{T[:2]} {row[T]}" for T in TYPES))
            # distinct keys per type, numbered in order of first appearance
            for T in TYPES:
                ids, seq = {}, []
                for row in K:
                    ids.setdefault(row[T], chr(ord('A') + len(ids)))
                    seq.append(ids[row[T]])
                print(f"  {T:7s} {''.join(seq)}")
        for rel, page in (('hand', x['same']), ('pairings', None)):
            t = derive(K, rel)
            print(f"  {rel:8s} truth: {t}")
        print(f"  page same  : p={x['same'] and x['same']['p']} s={x['same'] and x['same']['s']} entry={x['same'] and x['same']['entry']} back={x['same'] and x['same']['back']} checked={x['checked']}")
        print(f"  page mirror: {x['mirror']}")




def summary(path, data_path):
    """One line per row: page `same` vs the hand relation (same definitions), and the pairings-only truth."""
    data = json.load(open(data_path))
    rows = {(r['rule'], x['combo']): x for r in data['rules'] for x in r['rows']}
    fmt = lambda xs: ''.join('.' if v is None else str(v) for v in xs)
    print('combo     | page same p s entry back | hand: p n entry backN backShown | pairings: p n entry backN backShown | page mirror p s back | defs agree')
    for l in open(path):
        d = json.loads(l)
        x = rows[(d['rule'], d['combo'])]
        h, q, ps, m = derive(d['levels'], 'hand'), derive(d['levels'], 'pairings'), x['same'], x['mirror']
        agree = ps and ps['p'] == h['p'] and ps['s'] == h['s_page'] and ps['entry'] == h['entry'] and ps['back'] == h['back_from_n']
        mq = m and q and m['p'] == q['p'] and m['s'] == q['s_page'] and m['back'] == q['back_from_n'] and m['entry'] == q['entry']
        print(f"{d['combo']} | {ps['p']} {ps['s']} {fmt(ps['entry'])} {fmt(ps['back'])} | {h['p']} {h['n']} {fmt(h['entry'])} {fmt(h['back_from_n'])} {fmt(h['back_shown'])} | {q['p']} {q['n']} {fmt(q['entry'])} {fmt(q['back_from_n'])} {fmt(q['back_shown'])} | {m['p']} {m['s']} {fmt(m['back'])} | same={agree} mirror=pairings:{mq}")


summary(sys.argv[1], sys.argv[2]) if "--summary" in sys.argv else main()
