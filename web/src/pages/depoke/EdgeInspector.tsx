/**
 * One side of the opened metatile against every metatile that can lie
 * across it, at the iteration shown (`lib/hierarchy/edgeInspect.ts`): each
 * neighbour glued on with the crossings matched, its pokes and the circles
 * closed across the side marked; what the line through each crossing does
 * on each side; and the verdict on each family of nested U-turns.
 */
import { useMemo } from 'react';
import type { HexType } from '../../core';
import { inspectEdge, type EdgeInspection, type GluedEdge, type Join } from '../../lib/hierarchy/edgeInspect';
import { drawMetatile, sidePoint } from '../../lib/hierarchy/metatileDrawing';
import type { Border, State } from '../period/period';
import { TypeIcon } from '../strongHarmonics/SupertilePicture';
import { POINTS, drawnOf, offsetsOf, pathOf } from './model';

export const corner = (j: number): [number, number] => [Math.cos((j * Math.PI) / 3), Math.sin((j * Math.PI) / 3)];

/** Where a point of the neighbour's own drawing lies when its side jj is glued onto side j: turned, then half a turn about the side's middle. */
export function across(j: number, jj: number): (x: number, y: number) => [number, number] {
  const a = ((j - jj) * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a);
  const p = corner(j), q = corner(j + 1), mx = p[0] + q[0], my = p[1] + q[1];
  return (x, y) => [mx - (c * x - s * y), my - (s * x + c * y)];
}

/** Path data of a metatile's lines (as `drawnOf` lists them), split into those in `lit` and the rest, each point moved by `at`. */
export function lines(b: Border, lit: ReadonlySet<number>, at: (x: number, y: number) => [number, number]): { rest: string; on: string } {
  const d = drawMetatile(b.perEdge, drawnOf(b).lines, POINTS);
  const rest: number[][] = [], on: number[][] = [];
  for (let l = 0; l * 2 * POINTS < d.paths.length; l++) {
    const xy: number[] = [];
    for (let k = 0; k < POINTS; k++) xy.push(...at(d.paths[(l * POINTS + k) * 2], d.paths[(l * POINTS + k) * 2 + 1]));
    (lit.has(l) ? on : rest).push(xy);
  }
  return { rest: pathOf(rest), on: pathOf(on) };
}

/** The line index (in `drawnOf`) through crossing k of side j. */
function lineAt(b: Border, j: number, k: number): number {
  const p = offsetsOf(b.perEdge)[j] + k, low = Math.min(p, b.mate[p]);
  return drawnOf(b).lows.indexOf(low);
}

export const hexPoints = (at: (x: number, y: number) => [number, number]): string => [0, 1, 2, 3, 4, 5].map((j) => { const [x, y] = at(...corner(j)); return `${x.toFixed(4)},${(-y).toFixed(4)}`; }).join(' ');
export const same = (x: number, y: number): [number, number] => [x, y];

function Glued({ T, j, x, g, state }: { T: HexType; j: number; x: EdgeInspection; g: GluedEdge; state: State }): JSX.Element {
  const U = g.neighbour.type, jj = g.neighbour.edge, move = useMemo(() => across(j, jj), [j, jj]);
  const pic = useMemo(() => {
    const nearLit = new Set<number>(), farCircle = new Set<number>(), farPoke = new Set<number>();
    for (const c of g.circles) for (let k = 0; k < c.length; k += 2) { nearLit.add(lineAt(state[T], j, c[k])); farCircle.add(lineAt(state[U], jj, x.m - 1 - c[k + 1])); }
    for (const p of g.pokes) farPoke.add(lineAt(state[U], jj, x.m - 1 - p.i));
    const far = lines(state[U], new Set([...farCircle, ...farPoke]), move);
    const farCircles = lines(state[U], farCircle, move).on;
    const farPokes = lines(state[U], farPoke, move).on;
    return { near: lines(state[T], nearLit, same), farRest: far.rest, farCircles, farPokes };
  }, [state, T, U, j, jj, g, x.m, move]);
  const thin = x.m > 40;
  const xs: number[] = [], ys: number[] = [];
  for (let k = 0; k < 6; k++) { const a = corner(k), b = move(...corner(k)); xs.push(a[0], b[0]); ys.push(-a[1], -b[1]); }
  const x0 = Math.min(...xs) - 0.08, y0 = Math.min(...ys) - 0.08, w = Math.max(...xs) - x0 + 0.08, h = Math.max(...ys) - y0 + 0.08;
  const every = g.pokes.filter((p) => p.every).length;
  return (
    <figure className="dp-glued" data-testid="dp-glued" data-type={U} data-side={jj} data-pokes={g.pokes.length} data-every={every} data-circles={g.circles.length}>
      <svg className="dp-svg dp-glued__svg" viewBox={`${x0} ${y0} ${w} ${h}`} role="img" aria-label={`${T} side ${j} against ${U} side ${jj}`} style={{ aspectRatio: `${w} / ${h}` }}>
        <polygon points={hexPoints(same)} className="lg-hex" />
        <polygon points={hexPoints(move)} className="lg-hex is-far" />
        <path d={pic.near.rest} className={`lg-line${thin ? ' is-thin' : ''}`} />
        <path d={pic.farRest} className={`lg-line is-far${thin ? ' is-thin' : ''}`} />
        {pic.near.on ? <path d={pic.near.on} className="lg-line dp-circle" /> : null}
        {pic.farCircles ? <path d={pic.farCircles} className="lg-line dp-circle" /> : null}
        {pic.farPokes ? <path d={pic.farPokes} className="lg-line dp-poke-line" /> : null}
        {g.pokes.map((p) => {
          const a = sidePoint(j, (p.i + 1) / (x.m + 1)), b = sidePoint(j, (p.i + 2) / (x.m + 1));
          return <path key={p.i} className={`dp-poke${p.every ? ' is-every' : ''}`} d={`M${a[0].toFixed(3)} ${(-a[1]).toFixed(3)}L${b[0].toFixed(3)} ${(-b[1]).toFixed(3)}`} />;
        })}
      </svg>
      <figcaption>
        <span><TypeIcon type={U} size={12} /> {U}, side {jj}</span>
        <span data-testid="dp-glued-note">{noteOf(g, every)}</span>
      </figcaption>
      <Row x={x} g={g} />
    </figure>
  );
}

/**
 * The side drawn straight: crossing i at x = i + 1, T's line through each
 * crossing above it and the neighbour's below, an arc to the crossing it
 * comes back at or a stub with the side it leaves by. Circles closed across
 * the side and the neighbour's pokes are lit.
 */
function Row({ x, g }: { x: EdgeInspection; g: GluedEdge }): JSX.Element {
  const on = new Set<number>(), poke = new Set<number>();
  for (const c of g.circles) for (const k of c) on.add(k);
  for (const p of g.pokes) { poke.add(p.i); poke.add(p.i + 1); }
  const H = 6, U = 10;
  const arcs = (joins: readonly Join[], up: boolean): JSX.Element[] => {
    const out: JSX.Element[] = [];
    joins.forEach((y, i) => {
      const cls = on.has(i) ? 'dp-row__line is-circle' : !up && poke.has(i) && y.kind === 'back' && Math.abs(y.to - i) === 1 ? 'dp-row__line is-poke' : 'dp-row__line';
      if (y.kind === 'back') {
        if (y.to < i) return;
        const r = (y.to - i) / 2, h = Math.min(r, H);
        out.push(<path key={i} className={cls} d={`M${i + 1} 0A${r} ${h} 0 0 ${up ? 1 : 0} ${y.to + 1} 0`} />);
      } else {
        const d = up ? -H - 1 : H + 1;
        out.push(<path key={i} className={cls} d={`M${i + 1} 0V${d}`} />);
        out.push(<text key={`t${i}`} className="dp-row__side" x={i + 1} y={d + (up ? -0.6 : 1.6)}>{y.side}</text>);
      }
    });
    return out;
  };
  const w = x.m + 1;
  return (
    <div className="dp-row-scroll">
      <svg className="dp-row" viewBox={`0 ${-H - 3} ${w} ${2 * H + 6}`} style={{ width: `${Math.max(160, w * U)}px` }} role="img" aria-label="The side drawn straight">
        <line className="dp-row__edge" x1={0.4} y1={0} x2={w - 0.4} y2={0} />
        {arcs(x.near, true)}
        {arcs(g.joins, false)}
        {g.pokes.map((p) => <path key={`p${p.i}`} className={`dp-poke${p.every ? ' is-every' : ''}`} d={`M${p.i + 1} 0H${p.i + 2}`} />)}
      </svg>
    </div>
  );
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

function noteOf(g: GluedEdge, every: number): string {
  const pokes = g.pokes.length === 0 ? 'no pokes' : every === g.pokes.length ? `${plural(every, 'poke', 'pokes')}, every neighbour` : every === 0 ? `${plural(g.pokes.length, 'poke', 'pokes')}, this one only` : `${plural(g.pokes.length, 'poke', 'pokes')} (${every} every neighbour)`;
  return `${pokes}; ${plural(g.circles.length, 'circle', 'circles')}`;
}

const joinText = (y: Join): string => (y.kind === 'back' ? `↩ ${y.to}` : `→ ${y.side}`);

export function EdgeInspector({ state, type: T, side: j }: { state: State; type: HexType; side: number }): JSX.Element {
  const x = useMemo(() => inspectEdge(state, T, j), [state, T, j]);
  const pokes = x.neighbours.reduce((n, g) => n + g.pokes.length, 0);
  const circles = x.neighbours.reduce((n, g) => n + g.circles.length, 0);
  const unique = x.unique.filter(Boolean).length;
  return (
    <section className="dp-edge" data-testid="dp-edge" data-side={j} data-m={x.m} data-neighbours={x.neighbours.length} data-pokes={pokes} data-removable={x.removable} data-circles={circles} data-unique={unique} data-families={x.families.length}>
      <p className="dp-edge__lead" data-testid="dp-edge-lead">
        Side {j}: {plural(x.m, 'crossing', 'crossings')}, {plural(x.neighbours.length, 'metatile', 'metatiles')} can lie across.{' '}
        {plural(x.removable, 'poke', 'pokes')} every neighbour makes (these can come off); {plural(circles, 'circle', 'circles')} closed across the side over all neighbours;{' '}
        {unique} of {x.m} crossings joined the same way by every neighbour.
      </p>
      <div className="dp-glued-list">
        {x.neighbours.map((g) => <Glued key={`${g.neighbour.type}.${g.neighbour.edge}`} T={T} j={j} x={x} g={g} state={state} />)}
      </div>
      {x.families.length ? (
        <ul className="dp-families" data-count={x.families.length} data-testid="dp-families">
          {x.families.map((f) => (
            <li key={f.from} data-testid="dp-family" data-from={f.from} data-to={f.to} data-ways={f.ways}>
              Crossings {f.from}–{f.to}: {plural(f.turns, 'U-turn', 'U-turns')} on {T}, {f.far.every((n) => n === f.far[0]) ? `${f.far[0]} on each neighbour` : `${f.far.join(', ')} on the neighbours`};{' '}
              {f.ways === 1 ? `every neighbour joins them the same way (${plural(f.circles[0] ?? 0, 'circle', 'circles')})` : `joined ${f.ways} ways by ${x.neighbours.length} neighbours (circles: ${f.circles.join(', ')})`}.
            </li>
          ))}
        </ul>
      ) : <p className="cl-note" data-testid="dp-no-families">No U-turns on this side, on {T} or across it.</p>}
      <p className="dp-edge__lead">The line through each crossing on each side: ↩ k comes back at crossing k, → s leaves by side s. Shaded rows are joined the same way by every neighbour.</p>
      <div className="dp-joins-scroll">
        <table className="dp-joins" data-testid="dp-joins">
          <thead>
            <tr><th>Crossing</th><th>{T}</th>{x.neighbours.map((g) => <th key={`${g.neighbour.type}.${g.neighbour.edge}`}>{g.neighbour.type}.{g.neighbour.edge}</th>)}</tr>
          </thead>
          <tbody>
            {x.near.map((y, i) => (
              <tr key={i} className={x.unique[i] ? 'is-unique' : undefined} data-testid="dp-join-row" data-unique={x.unique[i] ? 'yes' : 'no'}>
                <td>{i}</td><td>{joinText(y)}</td>{x.neighbours.map((g) => <td key={`${g.neighbour.type}.${g.neighbour.edge}`}>{joinText(g.joins[i])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
