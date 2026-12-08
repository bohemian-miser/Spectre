/**
 * One corner of the opened metatile against every pair of metatiles that can
 * meet it at a vertex (`lib/hierarchy/corners.ts`): each configuration drawn
 * as three hexagons glued round the vertex, the corner arcs on a closed
 * circle in red and the other corner arcs in amber; the layers of the
 * corner's class with a verdict each; and a summary line.
 */
import { useMemo } from 'react';
import type { HexType } from '../../core';
import { configName, inspectCorner, type CornerLayer, type CornerView } from '../../lib/hierarchy/corners';
import type { State } from '../period/period';
import { across, corner, hexPoints, lines, same } from './EdgeInspector';
import { drawnOf } from './model';

const VERDICT: Record<CornerLayer['verdict'], string> = { removable: 'removable', some: 'circle at some configurations only', none: 'no circle' };

/** The corner of the unit hexagon a tap at (x, y) is within reach of, or null. */
export function cornerNear(x: number, y: number): number | null {
  let best: number | null = null, bestD = 0.25;
  for (let j = 0; j < 6; j++) {
    const [cx, cy] = corner(j), d = Math.hypot(x - cx, y - cy);
    if (d < bestD) { bestD = d; best = j; }
  }
  return best;
}

/** Corner j of the hexagon, marked. */
export function CornerMark({ j }: { j: number }): JSX.Element {
  const [x, y] = corner(j);
  return <circle className="dp-corner-mark" data-testid="dp-corner-mark" cx={x.toFixed(4)} cy={(-y).toFixed(4)} r={0.07} />;
}

/** Buttons for the six corners; tapping the pressed one lets go of it. */
export function CornerPicker({ value, onChange }: { value: number | null; onChange: (j: number | null) => void }): JSX.Element {
  return (
    <div className="cl-pathpick dp-sides" role="group" aria-label="Corner to inspect">
      <span>Corner</span>
      {[0, 1, 2, 3, 4, 5].map((j) => <button key={j} type="button" data-testid={`dp-corner-${j}`} aria-pressed={value === j} onClick={() => onChange(value === j ? null : j)}>{j}</button>)}
    </div>
  );
}

function Config({ v, state }: { v: CornerView; state: State }): JSX.Element {
  const c = v.config[v.me].corner;
  const pic = useMemo(() => {
    const move = [0, 1, 2].map((t) => {
      const k = (t - v.me + 3) % 3;
      if (k === 0) return same;
      return k === 1 ? across((c + 1) % 6, v.config[t].corner) : across(c, (v.config[t].corner + 1) % 6);
    });
    const tiles = v.config.map((g, t) => {
      const b = state[g.type], d = drawnOf(b);
      const index = (p: number, q: number): number => d.lows.indexOf(Math.min(p, q));
      const red = new Set(v.circles.map((x) => { const a = v.arcs[t][x[t]]; return index(a.p, a.q); }));
      const amber = new Set(v.arcs[t].map((a) => index(a.p, a.q)).filter((i) => !red.has(i)));
      const all = new Set([...red, ...amber]);
      return { red: lines(b, red, move[t]).on, amber: lines(b, amber, move[t]).on, rest: lines(b, all, move[t]).rest, thin: d.lows.length > 40 };
    });
    const xs: number[] = [], ys: number[] = [];
    for (const m of move) for (let k = 0; k < 6; k++) { const [x, y] = m(...corner(k)); xs.push(x); ys.push(-y); }
    const x0 = Math.min(...xs) - 0.06, y0 = Math.min(...ys) - 0.06;
    return { move, tiles, box: [x0, y0, Math.max(...xs) + 0.06 - x0, Math.max(...ys) + 0.06 - y0] };
  }, [v, state, c]);
  const [x0, y0, w, h] = pic.box, [vx, vy] = corner(c);
  return (
    <figure className="dp-corner-config" data-testid="dp-corner-config" data-config={configName(v.config)} data-circles={v.circles.length}>
      <svg className="dp-svg dp-corner-config__svg" viewBox={`${x0} ${y0} ${w} ${h}`} style={{ aspectRatio: `${w} / ${h}` }} role="img" aria-label={configName(v.config)}>
        {pic.move.map((m, t) => <polygon key={t} points={hexPoints(m)} className={`lg-hex${t === v.me ? '' : ' is-far'}`} />)}
        {pic.tiles.map((t, i) => <path key={`r${i}`} d={t.rest} className={`lg-line${t.thin ? ' is-thin' : ''}`} />)}
        {pic.tiles.map((t, i) => (t.amber ? <path key={`a${i}`} d={t.amber} className="lg-line dp-corner-arc" /> : null))}
        {pic.tiles.map((t, i) => (t.red ? <path key={`c${i}`} d={t.red} className="lg-line dp-corner-circle" /> : null))}
        <circle className="dp-corner-vertex" cx={vx} cy={-vy} r={0.03} />
      </svg>
      <figcaption>{configName(v.config)}</figcaption>
    </figure>
  );
}

export function CornerInspector({ state, type, corner: c, joins = false }: { state: State; type: HexType; corner: number; joins?: boolean }): JSX.Element {
  const x = useMemo(() => inspectCorner(state, type, c, { joins }), [state, type, c, joins]);
  const s = x.summary;
  return (
    <section className="dp-edge dp-corner" data-testid="dp-corner-inspector" data-corner={c} data-type={type}>
      <p className="dp-edge__lead" data-testid="dp-corner-summary" data-configs={s.configs} data-layers={s.layers} data-removable={s.removable}>
        {s.configs} {s.configs === 1 ? 'configuration' : 'configurations'} · {s.layers} {s.layers === 1 ? 'layer' : 'layers'} · {s.removable} removable
        {s.circlesPerLayer.length ? ` · circles per layer ${s.circlesPerLayer.join(', ')}` : ''}
      </p>
      <div className="dp-corner-configs">
        {x.views.map((v) => <Config key={`${configName(v.config)}.${v.me}`} v={v} state={state} />)}
      </div>
      <ol className="dp-corner-layers" data-testid="dp-corner-layers">
        {x.layers.map((l) => (
          <li key={l.depth} data-testid="dp-corner-layer" data-depth={l.depth} data-verdict={l.verdict}>
            Layer {l.depth}: {VERDICT[l.verdict]} ({l.circles} of {l.configs}){joins && l.ring && l.verdict !== 'removable' ? ' · two of three: ring with joins' : ''}
          </li>
        ))}
      </ol>
    </section>
  );
}
