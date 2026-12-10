/**
 * The search over the crossing graph (`cornerGraph.ts`) as a tree of sides.
 * It starts at one side of the corner class's ring, goes across to every
 * side that can lie against it and along each metatile's arc to its next
 * side, one link at a time, until every link leads back to a side already
 * found: the sides are closed, so their arcs only make circles, and they
 * come off together.
 */
import { useEffect, useMemo, useState } from 'react';
import { HEX_EDGE_LABELS } from '../../core';
import type { CornerGraph, LinkKind } from './cornerGraph';
import { SPEED } from './FilmView';

interface Link { readonly from: string; readonly to: string; readonly kind: LinkKind; readonly fresh: boolean }
interface Frame { readonly shown: number; readonly text: string; readonly closed: boolean }

const W = 720, BOX = { w: 150, h: 46 }, ROW = 110, TOP = 20;

export function CornerGraphView({ graph: D }: { graph: CornerGraph }): JSX.Element {
  const node = useMemo(() => new Map(D.nodes.map((n) => [n.id, n])), [D]);
  const colour = useMemo(() => new Map(D.types.map((t) => [t.type as string, t.color])), [D]);
  const sign = (id: string): string => { const n = node.get(id)!, l = HEX_EDGE_LABELS[n.type][n.edge]; return l.startsWith('-') ? `−${l.slice(1).split('.')[0]}` : `+${l.split('.')[0]}`; };
  const side = (id: string): string => `${node.get(id)!.type} edge ${sign(id)}`;

  // every link checked, in the search's order; the tree's links are the fresh ones
  const links: Link[] = useMemo(() => D.tree.flatMap((v) => v.checked.map((c) => ({ from: v.node, to: c.to, kind: c.kind, fresh: c.fresh }))), [D]);
  // a link back to a side already found is shown once, whichever way round it was checked
  const shownLinks = useMemo(() => {
    const seen = new Set<string>();
    return links.filter((l) => { const k = `${[l.from, l.to].sort().join('|')}|${l.kind}`; if (l.fresh || !seen.has(k)) { seen.add(k); return true; } return false; }).filter((l) => !(l.from === l.to));
  }, [links]);
  const isTreeEdge = (l: Link): boolean => D.tree.some((v) => v.node === l.to && v.parent === l.from && v.kind === l.kind) && l.fresh;
  const dropped = new Set(shownLinks.filter((l) => !l.fresh && shownLinks.some((m) => isTreeEdge(m) && ((m.from === l.to && m.to === l.from) || (m.from === l.from && m.to === l.to)) && m.kind === l.kind)));
  const steps = shownLinks.filter((l) => !dropped.has(l));

  const frames: Frame[] = useMemo(() => {
    const out: Frame[] = [{ shown: 0, closed: false, text: `Start at ${side(D.tree[0].node)}, on the ring of the class of ${D.cls.corners.join(', ')}: the crossing nearest the vertex.` }];
    steps.forEach((l, k) => out.push({ shown: k + 1, closed: false, text: l.kind === 'across' ? `Across ${side(l.from)}: ${side(l.to)} can lie against it.${l.fresh ? '' : ' Found already.'}` : `Along the arc in ${node.get(l.from)!.type}: from ${side(l.from)} to ${side(l.to)}.${l.fresh ? '' : ' Found already.'}` }));
    out.push({ shown: steps.length, closed: true, text: `Every arc and every side across leads back to these ${D.tree.length} sides: closed. Their arcs only make circles, ${D.circles.length} of them, one per configuration, and they come off together.` });
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [D, steps.length]);

  const [at, setAt] = useState(0), [loops, setLoops] = useState(0), [playing, setPlaying] = useState(true);
  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(() => { if (at + 1 === frames.length) setLoops((l) => l + 1); setAt((at + 1) % frames.length); }, ((frames[at].closed ? 4000 : 1600) / SPEED));
    return () => window.clearTimeout(id);
  }, [at, playing, frames]);

  // layout: the tree in rows by depth
  const depth = new Map<string, number>(), rows: string[][] = [];
  for (const v of D.tree) { const d = v.parent ? depth.get(v.parent)! + 1 : 0; depth.set(v.node, d); (rows[d] ??= []).push(v.node); }
  const pos = new Map<string, [number, number]>();
  rows.forEach((r, d) => r.forEach((n, i) => pos.set(n, [(W * (i + 1)) / (r.length + 1), TOP + BOX.h / 2 + d * ROW])));
  const H = TOP * 2 + BOX.h + (rows.length - 1) * ROW;
  const f = frames[at], visible = new Set<string>([D.tree[0].node]);
  steps.slice(0, f.shown).forEach((l) => { visible.add(l.from); visible.add(l.to); });
  const current = f.shown > 0 && !f.closed ? steps[f.shown - 1] : null;

  /** A link's curve: straight down the tree; a link back to a side already found bowed out, an arc one way and across the other, with its label at the middle of the curve. */
  const curve = (l: Link): { d: string; label: [number, number] } => {
    const [x1, y1] = pos.get(l.from)!, [x2, y2] = pos.get(l.to)!;
    if (isTreeEdge(l)) return { d: `M${x1} ${y1} L${x2} ${y2}`, label: [(x1 + x2) / 2, (y1 + y2) / 2] };
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, bow = (l.kind === 'line' ? 1 : -1) * (x1 <= x2 ? 1 : -1) * Math.max(60, 0.3 * len);
    const cx = (x1 + x2) / 2 - (dy / len) * bow, cy = (y1 + y2) / 2 + (dx / len) * bow;
    return { d: `M${x1} ${y1} Q${cx} ${cy} ${x2} ${y2}`, label: [0.25 * x1 + 0.5 * cx + 0.25 * x2, 0.25 * y1 + 0.5 * cy + 0.25 * y2] };
  };
  const step = (d: number): void => { setPlaying(false); setAt((at + d + frames.length) % frames.length); };
  return (
    <figure className="pf-clip pf-clip--wide" data-testid="pf-clip" data-name="corner-graph" data-state="ready">
      <div className="pf-film pf-cg" data-testid="pf-film" data-name="corner-graph" data-shot={at} data-shots={frames.length} data-loops={loops} data-stage={f.closed ? 'closed' : 'search'}>
        <svg className="pf-cg__tree" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The sides the search reaches, and the links between them">
          {steps.slice(0, f.shown).map((l, k) => {
            const tree = isTreeEdge(l), c = curve(l);
            return (
              <g key={k} className={`pf-cg__link pf-cg__link--${l.kind}${tree ? ' is-tree' : ' is-back'}${l === current ? ' is-current' : ''}${f.closed ? ' is-closed' : ''}`}>
                <path d={c.d} />
                <text x={c.label[0]} y={c.label[1] + 4} className="pf-cg__tl">{l.kind === 'across' ? 'across' : 'arc'}</text>
              </g>
            );
          })}
          {D.tree.map((v) => {
            const [x, y] = pos.get(v.node)!;
            return (
              <g key={v.node} className={`pf-cg__side${visible.has(v.node) ? '' : ' is-hidden'}${current && current.to === v.node ? ' is-current' : ''}${f.closed ? ' is-closed' : ''}`}>
                <rect x={x - BOX.w / 2} y={y - BOX.h / 2} width={BOX.w} height={BOX.h} rx={8} className="pf-cg__under" />
                <rect x={x - BOX.w / 2} y={y - BOX.h / 2} width={BOX.w} height={BOX.h} rx={8} style={{ fill: colour.get(node.get(v.node)!.type) }} />
                <text x={x} y={y + 5} className="pf-cg__label">{side(v.node)}</text>
              </g>
            );
          })}
        </svg>
        <div className="pf-cg__bar">
          <span className="pf-cg__text">{f.text}</span>
          <span className="pf-cg__controls">
            <button type="button" onClick={() => step(-1)} aria-label="Back one step">◀</button>
            <button type="button" onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</button>
            <button type="button" onClick={() => step(1)} aria-label="On one step">▶</button>
          </span>
        </div>
      </div>
      <figcaption>
        <span data-testid="pf-caption">From one side of the ring, every link leads only to sides already found: closed. {D.rule} · {D.combo}, level {D.level}.</span>{' '}
        <a href={`${import.meta.env.BASE_URL}depoke.html?rule=${D.rule}&combo=${D.combo}&corners=1`} data-testid="pf-link">Meta (depoke), corners</a>
      </figcaption>
    </figure>
  );
}
