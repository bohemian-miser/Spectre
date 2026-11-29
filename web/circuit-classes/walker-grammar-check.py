"""Tests on a visit grammar (walker-grammar.ts output) along one chain.

Usage: python3 walker-grammar-check.py <grammar.json> <member,member,...>

- base: the words of at most 19 tiles; is every larger word of the chain a string over them and single tiles?
- thirds: is each member's circuit one word three times?
- lift: is some larger word the image of a smaller one under a map sending each base symbol to a fixed string
  (a reversed symbol to the reversed string)? Exhaustive up to a node cap.
- counts: occurrences of each word per member, from the member it is first met in.
"""
import json, sys
from collections import Counter
sys.setrecursionlimit(100000)
G = json.load(open(sys.argv[1])); W = G['words']
chain = sys.argv[2].split(',')
inchain = [w for w in W if w['first'] in chain]
BASE = {w['id'] for w in inchain if 0 < w['level'] and w['len'] <= 19}
tot = lambda w, n: w['poke'].get(n, 0) + w['pass'].get(n, 0)


def exp(x):
    back = x < 0; i = -x - 1 if back else x
    w = W[i]
    if i in BASE or w['level'] == 0:
        s = ('w%d' if i in BASE else 't%d') % i
        return [s.upper() if back else s]
    out = []
    for y in w['rhs']:
        out += exp(y)
    return [c.swapcase() for c in reversed(out)] if back else out


rev = lambda s: [c.swapcase() for c in reversed(s)]


def morph(a, b, cap=3000000):
    n = len(b); best = [0]; nodes = [0]
    cnt = Counter(c.lower() for c in a)
    img = {}

    def go(i, p, claimed, opened):
        while i < len(a):
            k = a[i].lower()
            if k not in img:
                break
            w = img[k] if a[i] == k else rev(img[k])
            if b[p:p + len(w)] != w:
                best[0] = max(best[0], i); return False
            p += len(w); i += 1
        if i == len(a):
            return p == n
        best[0] = max(best[0], i)
        k = a[i].lower(); c = cnt[k]; l = 1
        while claimed + c * l + opened - c <= n:
            nodes[0] += 1
            if nodes[0] > cap:
                return False
            w = b[p:p + l]
            img[k] = w if a[i] == k else rev(w)
            if go(i + 1, p + l, claimed + c * l, opened - c):
                return True
            l += 1
        img.pop(k, None); return False

    ok = go(0, 0, 0, len(a))
    return (dict(img) if ok else None), best[0], nodes[0] > cap


big = [w for w in inchain if w['level'] > 0 and w['id'] not in BASE]
syms = Counter()
for w in big:
    syms.update(c.lower() for c in exp(w['id']))
print(f"base words (at most 19 tiles, above tile level): {', '.join('w%d(%d)' % (i, W[i]['len']) for i in sorted(BASE))}")
print(f"symbols the {len(big)} larger words are written in: {', '.join(sorted(syms))}")
tiles = sorted(s for s in syms if s.startswith('t'))
print(f"single tiles among them: {len(tiles)}")

print('\nthirds:')
whole = {}
for n in chain:
    w = next(w for w in W if w['first'] == n and str(w['len']) == n)
    s = exp(w['id']) if w['id'] not in BASE else None
    whole[n] = w
    if s is None:
        print(f'  {n}: the circuit is itself a base word'); continue
    k = len(s) // 3
    print(f"  {n}: {len(s)} symbols; one word three times: {len(s) % 3 == 0 and s[:k] == s[k:2 * k] == s[2 * k:]}")

print('\nlift (smaller word -> larger word, symbols | result):')
order = sorted(big, key=lambda w: w['len'])
for a in order:
    for b in order:
        if chain.index(b['first']) != chain.index(a['first']) + 1:
            continue
        sa, sb = exp(a['id']), exp(b['id'])
        if len(sb) <= len(sa) or len(sa) < 4 or len(sb) > 1000:
            continue
        img, best, capped = morph(sa, sb)
        if img is None:
            res = f"none{' (cut off)' if capped else ''}, read {best} of {len(sa)}"
        else:
            longest = max(len(v) for v in img.values())
            fixed = sum(1 for k, v in img.items() if v == [k])
            res = f"map found: {fixed} of {len(img)} symbols sent to themselves, longest image {longest} of {len(sb)} symbols"
        print(f"  w{a['id']}({a['len']}) -> w{b['id']}({b['len']}): {len(sa)} -> {len(sb)} | {res}")

print('\ncounts per member from the first it is met in (pokes + passes):')
for w in inchain:
    if w['level'] > 0:
        k = chain.index(w['first'])
        print(f"  w{w['id']} ({w['len']}) first in {w['first']}: {' '.join(str(tot(w, n)) for n in chain[k:])}")
