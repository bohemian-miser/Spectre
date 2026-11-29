"""Pictures of poke words from walker-geo.ts output.

Usage: python3 walker-pics.py <geo.json> <outdir> <tag> words <member> <title> [shared-with-members]
       python3 walker-pics.py <geo.json> <outdir> <tag> context <member>
       python3 walker-pics.py <geo.json> <outdir> <tag> parts <member>

words:   one panel per poke word of <member>, turned, and mirrored where needed, so that the two tile edges it crosses are level, the word above
         them and the end its word is read from (green) on the left; sheets by size, one scale per sheet.
context: the whole circuit, visits two levels below its top coloured: passes one colour, each poke by its word.
parts:   each poke word of <member> made of smaller words, its tiles coloured by the word of the visit one level down.
"""
import json, sys, math
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection, LineCollection

geo, outdir, tag, mode, member = sys.argv[1:6]
G = json.load(open(geo))
M = G['members']
WORDS = {w['id']: w for w in G['words']}
PAL = [matplotlib.colors.to_hex(c) for name in ('tab20', 'tab20b', 'tab20c') for c in plt.get_cmap(name).colors]
PAL = PAL[0::2] + PAL[1::2]  # strong colours first
colour = lambda wid: PAL[wid % len(PAL)] if wid >= 0 else '#c8c8c8'
SKEL = '#3b3b3b'


def tiles_of(name, a, b):
    t = np.array(M[name]['tiles'][a * 12:b * 12]).reshape(-1, 6, 2)
    return t


def strand_of(name, a, b):
    m = M[name]
    t = tiles_of(name, a, b)
    pts = []
    for i in range(b - a):
        e, x = m['entry'][a + i], m['exit'][a + i]
        p = (t[i, e] + t[i, (e + 1) % 6]) / 2
        q = (t[i, x] + t[i, (x + 1) % 6]) / 2
        c = t[i].mean(axis=0)
        # a curve from the middle of the entry edge to the middle of the exit edge, bent towards the tile's middle
        s = np.linspace(0, 1, 9)[:, None]
        pts.append((1 - s) ** 2 * p + 2 * s * (1 - s) * (0.5 * c + 0.25 * (p + q)) + s ** 2 * q)
    return np.concatenate(pts)


def frame(name, w):
    """Rotation and shift putting the entry edge's middle at the origin and the exit edge's middle on the +x axis, the word above."""
    m = M[name]
    a, b = w['a'], w['b']
    t = tiles_of(name, a, b)
    e, x = m['entry'][a], m['exit'][b - 1]
    p = (t[0, e] + t[0, (e + 1) % 6]) / 2
    q = (t[-1, x] + t[-1, (x + 1) % 6]) / 2
    if w['back']:
        p, q = q, p
    d = q - p
    if np.hypot(*d) < 1e-9:
        d = t[0, (e + 1) % 6] - t[0, e]
    ang = -math.atan2(d[1], d[0])
    R = np.array([[math.cos(ang), -math.sin(ang)], [math.sin(ang), math.cos(ang)]])
    cen = (t.reshape(-1, 2) - p) @ R.T
    if cen[:, 1].mean() < 0:
        R = np.array([[1, 0], [0, -1]]) @ R  # mirrored, so that the word is above the edge with its first tile on the left
    return lambda z: (np.asarray(z) - p) @ R.T


def draw_word(ax, name, w, fill=None, kids=None, lw=0.5):
    m = M[name]
    a, b = w['a'], w['b']
    f = frame(name, w)
    t = f(tiles_of(name, a, b))
    if kids is None:
        cols = [fill or colour(w['id'])] * (b - a)
    else:
        cols = ['#d9d9d9'] * (b - a)
        for k in kids:
            if k['b'] - k['a'] > 1:
                for i in range(k['a'], k['b']):
                    cols[i - a] = colour(k['word'])
    ax.add_collection(PolyCollection(t, facecolors=cols, edgecolors='white', linewidths=lw * 0.6, alpha=0.9))
    for j, e in enumerate(w['outline']):
        pts = f(np.array(e).reshape(-1, 2))
        ax.plot(pts[:, 0], pts[:, 1], color='#d62728' if j == w['edge'] else '#555555', lw=1.8 if j == w['edge'] else 0.8, zorder=2 if j == w['edge'] else 1)
    s = f(strand_of(name, a, b))
    ax.plot(s[:, 0], s[:, 1], color='black', lw=lw * 1.6, zorder=3)
    e, x = m['entry'][a], m['exit'][b - 1]
    T = f(tiles_of(name, a, b))
    ends = ((T[0], e), (T[-1], x))
    if w['back']:
        ends = ends[::-1]
    for (tile, edge), c in zip(ends, ('#00a651', '#0057e7')):
        ax.plot([tile[edge, 0], tile[(edge + 1) % 6, 0]], [tile[edge, 1], tile[(edge + 1) % 6, 1]], color=c, lw=3.2, zorder=4, solid_capstyle='round')
    return t.reshape(-1, 2)


def save(fig, stem):
    fig.savefig(f'{outdir}/{stem}.svg')
    fig.savefig(f'{outdir}/{stem}.png', dpi=110)
    plt.close(fig)
    print(f'{outdir}/{stem}.svg')


if mode == 'words':
    title = sys.argv[6]
    shared = sys.argv[7].split(',') if len(sys.argv) > 7 else []
    mine = [w for w in G['words'] if w['poke'].get(member, 0) > 0]
    mine.sort(key=lambda w: w['len'])
    names = [n for n in G['names']]
    groups = [('small', [w for w in mine if w['len'] <= 50]), ('medium', [w for w in mine if 50 < w['len'] <= 400]), ('large', [w for w in mine if 400 < w['len'] <= 2000]), ('huge', [w for w in mine if w['len'] > 2000])]
    for gname, ws in groups:
        if not ws:
            continue
        ext = []
        for w in ws:
            f = frame(w['member'], w)
            t = f(tiles_of(w['member'], w['a'], w['b'])).reshape(-1, 2)
            ext.append((t[:, 0].min(), t[:, 0].max(), t[:, 1].min(), t[:, 1].max()))
        half = max(max(e[1] - e[0], e[3] - e[2]) for e in ext) / 2 * 1.12 + 1.5
        cols = min(4, len(ws)) if gname in ('small', 'medium') else min(3, len(ws))
        rows = math.ceil(len(ws) / cols)
        size = 4.6 if gname in ('small', 'medium') else 6.5
        fig, axes = plt.subplots(rows, cols, figsize=(cols * size, rows * (size + 0.95)), squeeze=False)
        for ax in axes.flat:
            ax.axis('off')
        for ax, w, e in zip(axes.flat, ws, ext):
            draw_word(ax, w['member'], w, lw=0.9 if gname == 'small' else 0.5 if gname == 'medium' else 0.3 if gname == 'large' else 0.15)
            cx, cy = (e[0] + e[1]) / 2, (e[2] + e[3]) / 2
            ax.set_xlim(cx - half, cx + half); ax.set_ylim(cy - half, cy + half); ax.set_aspect('equal')
            cnt = '  '.join(f"{n}: {w['poke'].get(n, 0)}" for n in names if n in title.split('|')[1].split(','))
            also = [n for n in shared if w['poke'].get(n, 0) + w['pass'].get(n, 0) > 0]
            ax.set_title(f"w{w['id']}  {w['len']} tiles  first in {w['first']}\npokes  {cnt}\ndrawn in the {w['member']}, level-{w['pokeLevel']} {w['supertile']}" + (f"\nalso in family 07 ({', '.join(also)})" if also else ('\nnot in family 07' if shared else '')), fontsize=9)
        fig.suptitle(f"{title.split('|')[0]}: poke words, {gname} ({len(ws)}); one scale on this sheet (panel {2 * half:.0f} tile edges wide).\nturned and mirrored so the word reads from the green tile edge (left) to the blue (right); red: the supertile edge poked through, grey: rest of that supertile's outline", fontsize=11)
        fig.tight_layout(rect=(0, 0, 1, 0.94 if rows > 1 else 0.88), h_pad=3.0)
        save(fig, f'{tag}-words-{gname}')

elif mode == 'context':
    m = M[member]
    t = np.array(m['tiles']).reshape(-1, 6, 2)
    cols = [SKEL] * m['N']
    used = {}
    for v in m['context']['visits']:
        if v['poke']:
            used[v['word']] = used.get(v['word'], 0) + 1
            for i in range(v['a'], v['b']):
                cols[i] = colour(v['word'])
    span = max(np.ptp(t[:, :, 0]), np.ptp(t[:, :, 1]))
    fig, ax = plt.subplots(figsize=(16, 16))
    ax.add_collection(PolyCollection(t, facecolors=cols, edgecolors='white', linewidths=0.15 if m['N'] > 5000 else 0.4))
    s = strand_of(member, 0, m['N'])
    ax.plot(s[:, 0], s[:, 1], color='black', lw=0.25 if m['N'] > 5000 else 0.6)
    pad = span * 0.03
    ax.set_xlim(t[:, :, 0].min() - pad, t[:, :, 0].max() + pad); ax.set_ylim(t[:, :, 1].min() - pad, t[:, :, 1].max() + pad)
    ax.set_aspect('equal'); ax.axis('off')
    npass = sum(1 for v in m['context']['visits'] if not v['poke'])
    handles = [plt.Rectangle((0, 0), 1, 1, color=SKEL, label=f'{npass} passes at level {m["context"]["level"]} (skeleton)')]
    for wid, n in sorted(used.items(), key=lambda kv: WORDS[kv[0]]['len'] if kv[0] in WORDS else 0):
        handles.append(plt.Rectangle((0, 0), 1, 1, color=colour(wid), label=f"w{wid}  {WORDS[wid]['len']} tiles  x{n}" if wid in WORDS else f'? x{n}'))
    ax.legend(handles=handles, loc='upper left', fontsize=10, title=f'{tag}: the {member}, visits to level-{m["context"]["level"]} supertiles')
    fig.tight_layout()
    save(fig, f'{tag}-context-{member}')

elif mode == 'parts':
    ws = [w for w in G['words'] if w['poke'].get(member, 0) > 0 and sum(1 for k in w['kids'] if k['b'] - k['a'] > 1) > 0]
    ws.sort(key=lambda w: w['len'])
    for w in ws:
        fig, ax = plt.subplots(figsize=(9, 9.6))
        pts = draw_word(ax, w['member'], w, kids=w['kids'], lw=0.9 if w['len'] < 60 else 0.5 if w['len'] < 900 else 0.25)
        pad = max(np.ptp(pts[:, 0]), np.ptp(pts[:, 1])) * 0.06 + 1
        cx, cy = (pts[:, 0].min() + pts[:, 0].max()) / 2, (pts[:, 1].min() + pts[:, 1].max()) / 2
        half = max(np.ptp(pts[:, 0]), np.ptp(pts[:, 1])) / 2 + pad
        ax.set_xlim(cx - half, cx + half); ax.set_ylim(cy - half, cy + half); ax.set_aspect('equal'); ax.axis('off')
        seq = w['kids'] if not w['back'] else w['kids'][::-1]
        used = {}
        for k in seq:
            if k['b'] - k['a'] > 1:
                used[k['word']] = used.get(k['word'], 0) + 1
        loose = sum(1 for k in seq if k['b'] - k['a'] == 1)
        handles = [plt.Rectangle((0, 0), 1, 1, color=colour(i), label=f"w{i}  {k['len'] if (k := WORDS.get(i)) else '?'} tiles  x{n}" if i in WORDS else f'w{i} (pass only) x{n}') for i, n in used.items()]
        if loose:
            handles.append(plt.Rectangle((0, 0), 1, 1, color='#d9d9d9', label=f'{loose} single tiles'))
        ax.legend(handles=handles, loc='upper right', fontsize=9)
        rule = ' '.join((f"w{k['word']}" if k['b'] - k['a'] > 1 else 't') for k in seq)
        ax.set_title(f"{tag}: w{w['id']} ({w['len']} tiles, first in {w['first']}) by the visits one level down, in walk order from the green edge:\n" + '\n'.join(rule[i:i + 110] for i in range(0, min(len(rule), 440), 110)) + (' ...' if len(rule) > 440 else ''), fontsize=8)
        fig.tight_layout()
        save(fig, f'{tag}-parts-w{w["id"]}-{w["len"]}')
