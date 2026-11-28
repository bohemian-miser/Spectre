"""Sort every foundational circuit of a defects sweep by how it relates to its closest circuit two levels down.

Usage: python3 defects-summary.py data/defects/023468-L9

For each foundational circuit B and its best match A (defects.ts), reading A's levels from the top:
  agree   the top levels where B two levels up reads exactly as A, and the longest of those readings in tokens
  first   the first level that differs: its defects and B's length over A's there

Classes:
  exact     every level compared agrees: the page's rule rejected it for its family or for too few levels
  pokes     agrees exactly at the top, then the first level that differs has at most MAX_POKES defects,
            lengths within 25% and similarity 0.7 or more: A grown, with local detours
  shortcut  agrees exactly on a reading of at least MIN_TOKENS, then B is under half A's length: same outline, fewer seams
  outline   agrees exactly only on readings under MIN_TOKENS: shares a coarse route and no more
  unrelated nothing agrees
  alone     nothing born two levels down
"""
import json, sys, glob, os, collections

MIN_TOKENS = 6
MAX_POKES = 6


def classify(c):
    b = c['best']
    if not b or not b['levels']:
        return 'alone', None
    lv = b['levels']
    agree = []
    for l in lv:
        if l['distance'] == 0:
            agree.append(l)
        else:
            break
    first = lv[len(agree)] if len(agree) < len(lv) else None
    info = {
        'of': b['ofLength'], 'ofStatus': b['ofStatus'], 'sameFamily': b['ofFamily'] == c['family'],
        'agreeLevels': [l['level'] for l in agree], 'agreeTokens': max([l['lenA'] for l in agree], default=0),
        'first': first and {'level': first['level'], 'lenA': first['lenA'], 'lenB': first['lenB'],
                            'defects': len(first['defects']), 'similarity': round(first['similarity'], 3),
                            'sizes': sorted((d['lost'] + d['gained'] for d in first['defects']), reverse=True)[:8]},
    }
    if first is None:
        return 'exact', info
    if not agree:
        return 'unrelated', info
    ratio = first['lenB'] / first['lenA']
    if len(first['defects']) <= MAX_POKES and 0.75 <= ratio <= 1.25 and first['similarity'] >= 0.7:
        return 'pokes', info
    if info['agreeTokens'] >= MIN_TOKENS and ratio < 0.5:
        return 'shortcut', info
    return 'outline', info


def main(d):
    rows = []
    for f in sorted(glob.glob(os.path.join(d, '[0-9]*.json'))):
        j = json.load(open(f))
        for c in j['circuits']:
            cls, info = classify(c)
            rows.append({'combo': j['combo'], 'level': c['level'], 'tiles': c['length'], 'nugget': c['nugget'], 'class': cls, **(info or {})})
    count = collections.Counter(r['class'] for r in rows)
    print(f"{len(set(r['combo'] for r in rows))} combinations, {len(rows)} foundational circuits born at 3 or above")
    for k in ['alone', 'unrelated', 'outline', 'shortcut', 'pokes', 'exact']:
        print(f'  {k:9} {count[k]}')
    by = collections.defaultdict(collections.Counter)
    for r in rows:
        by[r['level']][r['class']] += 1
    print('\nby birth level:')
    for lv in sorted(by):
        print(f'  {lv}: ' + ', '.join(f'{k} {v}' for k, v in sorted(by[lv].items())))
    for k in ['exact', 'pokes', 'shortcut']:
        sel = [r for r in rows if r['class'] == k]
        print(f'\n{k}: {len(sel)}')
        for r in sorted(sel, key=lambda r: -r['tiles'])[:25]:
            fst = r['first']
            print(f"  {r['combo']} {r['tiles']} at {r['level']} ({'nugget' if r['nugget'] else 'root'}) <- {r['of']} ({r['ofStatus']}"
                  f"{', same family' if r['sameFamily'] else ', other family'}); agrees at {r['agreeLevels']} ({r['agreeTokens']} tokens)"
                  + (f"; level {fst['level']}: {fst['lenA']}->{fst['lenB']} tokens, {fst['defects']} defects {fst['sizes']}" if fst else ''))
    json.dump(rows, open(os.path.join(d, 'summary.json'), 'w'))


main(sys.argv[1])
