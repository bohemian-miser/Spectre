/**
 * The ancestor stacks still possible, bundled: one row per level (the tile,
 * its parent, its grandparent, …), one column per type. A dot is the stacks
 * with that type at that level; a line, the stacks going from one type to
 * the next level's type, as wide as how many there are. `shown` is drawn
 * over `behind` (drawn faint), so a choice, or a landing hovered, shows which
 * of the stacks behind it keeps, at every level.
 *
 * `StackFlow` draws the same for any stacks, each stack in a group: a line
 * is split side by side into its groups, each in the group's colour, faint
 * or strong. `path` marks one stack, its bottom `forgotten` levels greyed,
 * and `onLine`/`onDot` make the lines and dots clickable.
 */
import { useMemo, type ReactNode } from 'react';

import { HEX_TYPES, type HexType, type Link } from '../../core';
import { tileColor } from '../../lib/palette';
import type { World } from './possible';
import '../../styles/ancestorFlow.css';

/** Stacks drawn alike: a colour (none for the stylesheet's) and whether strong. */
export interface FlowGroup { readonly tone: string | null; readonly strong: boolean }

interface Bundles {
  readonly total: number;
  readonly depth: number;
  /** level -> type -> stacks (level 0 is the tile) */
  readonly nodes: readonly Map<HexType, number>[];
  /** `level type type` (the type at level and at level + 1) -> stacks per group, by place in `groups` */
  readonly lines: ReadonlyMap<string, number[]>;
}

function bundle(start: HexType, chains: readonly (readonly Link[])[], groupOf: (i: number) => number): Bundles {
  const nodes: Map<HexType, number>[] = [];
  const lines = new Map<string, number[]>();
  let depth = 0;
  chains.forEach((chain, i) => {
    const types = [start, ...chain.map((l) => l.parent)];
    const g = groupOf(i);
    depth = Math.max(depth, types.length);
    types.forEach((t, k) => {
      const m = nodes[k] ?? (nodes[k] = new Map());
      m.set(t, (m.get(t) ?? 0) + 1);
      if (k + 1 < types.length) {
        const key = `${k} ${t} ${types[k + 1]}`;
        const per = lines.get(key) ?? (lines.set(key, []), lines.get(key)!);
        per[g] = (per[g] ?? 0) + 1;
      }
    });
  });
  return { total: chains.length, depth, nodes, lines };
}

const COL = 30;
const ROW = 24;
const LEFT = 26;
const TOP = 16;
const x = (t: HexType): number => LEFT + HEX_TYPES.indexOf(t) * COL + COL / 2;
const y = (k: number): number => TOP + k * ROW + ROW / 2;
const curve = (k: number, from: HexType, to: HexType, dx = 0): string => {
  const x1 = x(from) + dx, y1 = y(k), x2 = x(to) + dx, y2 = y(k + 1);
  return `M${x1} ${y1} C${x1} ${y1 + ROW / 2} ${x2} ${y2 - ROW / 2} ${x2} ${y2}`;
};
const count = (n: number): string => n.toLocaleString('en-US');
const levelName = (k: number): string => (k === 0 ? 'the tile' : k === 1 ? 'parent' : k === 2 ? 'grandparent' : `level ${k}`);

interface Layer { readonly b: Bundles; readonly groups: readonly FlowGroup[]; readonly cls: string }

function Bundled({ layer, total, onLine, onDot, fill = tileColor }: { layer: Layer; total: number; onLine?(k: number, from: HexType, to: HexType): void; onDot?(k: number, t: HexType): void; fill?(t: HexType): string }): JSX.Element {
  const { b, groups } = layer;
  const lineW = (n: number): number => Math.max(0.5, 9 * Math.sqrt(n / total));
  const dotR = (n: number): number => Math.max(2, 9 * Math.sqrt(n / total));
  return (
    <g className={layer.cls}>
      {[...b.lines].map(([key, per]) => {
        const [k, from, to] = key.split(' ') as [string, HexType, HexType];
        const n = per.reduce((a, m) => a + (m ?? 0), 0);
        const w = lineW(n);
        const tip = `${count(n)} stacks: ${from} at ${levelName(Number(k))}, ${to} above it`;
        let left = -w / 2;
        return (
          <g key={key} data-line={key}>
            {per.map((m, g) => {
              if (!m) return null;
              const part = (w * m) / n, dx = left + part / 2;
              left += part;
              const { tone, strong } = groups[g];
              return (
                <path
                  key={g}
                  d={curve(Number(k), from, to, per.length > 1 ? dx : 0)}
                  strokeWidth={part}
                  strokeOpacity={tone === null ? 0.25 + 0.75 * Math.sqrt(n / total) : undefined}
                  className={`wk-flow__line${tone === null ? '' : strong ? ' is-strong' : ' is-faint'}`}
                  style={tone === null ? undefined : { stroke: tone }}
                  data-tone={tone ?? ''}
                  data-strong={strong}
                  data-stacks={m}
                ><title>{tip}</title></path>
              );
            })}
            {onLine && <path d={curve(Number(k), from, to)} strokeWidth={Math.max(7, w)} className="wk-flow__hit" onClick={() => onLine(Number(k), from, to)}><title>{tip}</title></path>}
          </g>
        );
      })}
      {b.nodes.map((m, k) => [...m].map(([t, n]) => (
        <circle key={`${k}${t}`} cx={x(t)} cy={y(k)} r={dotR(n)} fill={fill(t)} className={`wk-flow__dot${onDot ? ' is-live' : ''}`} onClick={onDot && (() => onDot(k, t))} data-dot={`${k} ${t}`}>
          <title>{`${levelName(k)}: ${t} in ${count(n)} stacks`}</title>
        </circle>
      )))}
    </g>
  );
}

function Frame({ depth, testId, stacks, className = '', children }: { depth: number; testId: string; stacks: number; className?: string; children: ReactNode }): JSX.Element {
  const width = LEFT + HEX_TYPES.length * COL + 4;
  const height = TOP + depth * ROW + 4;
  return (
    <svg className={`wk-flow${className}`} width={width} height={height} viewBox={`0 0 ${width} ${height}`} data-testid={testId} data-stacks={stacks}>
      {HEX_TYPES.map((t) => <text key={t} x={x(t)} y={9} textAnchor="middle" className="wk-flow__head">{t.slice(0, 2)}</text>)}
      {Array.from({ length: depth }, (_, k) => <text key={k} x={LEFT - 6} y={y(k)} textAnchor="end" dominantBaseline="central" className="wk-flow__level">{k}</text>)}
      {children}
    </svg>
  );
}

const PLAIN: readonly FlowGroup[] = [{ tone: null, strong: true }];
const chainsOf = (worlds: readonly World[]): Link[][] => worlds.map((w) => [...w.chain]);

export function AncestorFlow({ start, shown, behind }: { start: HexType; shown: readonly World[]; behind?: readonly World[] | null }): JSX.Element {
  const front = useMemo(() => bundle(start, chainsOf(shown), () => 0), [start, shown]);
  const back = useMemo(() => (behind && behind !== shown ? bundle(start, chainsOf(behind), () => 0) : null), [start, behind, shown]);
  const total = Math.max(front.total, back?.total ?? 0, 1);
  return (
    <Frame depth={Math.max(front.depth, back?.depth ?? 0)} testId="wk-flow" stacks={front.total}>
      {back && <Bundled layer={{ b: back, groups: PLAIN, cls: 'wk-flow__behind' }} total={total} />}
      <Bundled layer={{ b: front, groups: PLAIN, cls: 'wk-flow__shown' }} total={total} />
    </Frame>
  );
}

/**
 * Stacks of one start tile, each in group `groupOf(i)` of `groups`, with
 * `path` (a stack, bottom up) marked through them.
 */
export function StackFlow(props: {
  start: HexType;
  stacks: readonly (readonly Link[])[];
  groups: readonly FlowGroup[];
  groupOf(i: number): number;
  path?: readonly Link[] | null;
  onLine?(k: number, from: HexType, to: HexType): void;
  onDot?(k: number, t: HexType): void;
  /** Levels of the path below this one are drawn greyed. */
  forgotten?: number;
  /** The dots' fill, by type; the type's colour without. */
  dotFill?(t: HexType): string;
  /** The stacks the widths are measured against, when `stacks` are some of them. */
  of?: number;
  testId: string;
}): JSX.Element {
  const { start, stacks, groupOf, path, forgotten = 0, dotFill = tileColor } = props;
  const b = useMemo(() => bundle(start, stacks, groupOf), [start, stacks, groupOf]);
  const types = path ? [start, ...path.map((l) => l.parent)] : null;
  return (
    <Frame depth={Math.max(b.depth, types?.length ?? 0)} testId={props.testId} stacks={b.total} className={props.groups.some((g) => g.strong) ? ' has-strong' : ''}>
      <Bundled layer={{ b, groups: props.groups, cls: 'wk-flow__shown' }} total={Math.max(1, b.total, props.of ?? 0)} onLine={props.onLine} onDot={props.onDot} fill={dotFill} />
      {types && (
        <g className="wk-flow__path" data-testid={`${props.testId}-path`} data-types={types.join(' ')} data-forgotten={forgotten}>
          {types.slice(1).map((t, k) => <path key={k} d={curve(k, types[k], t)} className={k < forgotten ? 'is-forgotten' : ''} />)}
          {types.map((t, k) => <circle key={k} cx={x(t)} cy={y(k)} r={4} fill={dotFill(t)} className={k < forgotten ? 'is-forgotten' : ''} data-level={k} />)}
        </g>
      )}
    </Frame>
  );
}

export default AncestorFlow;
