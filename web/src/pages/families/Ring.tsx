/** A kind's ring drawn from its turn word through the middles of the edges it crosses (`breakdowns/data.ts`, `pathOf`); a ring too long to keep its word is a square with its tiles. */
import { useMemo } from 'react';
import { pathOf } from '../breakdowns/data';
import { compact } from '../foundations/data';
import { unitOf, type Kind } from './kinds';

export function Ring(props: { kind: Kind; size: number; nugget?: boolean }): JSX.Element {
  const { kind, size } = props;
  const unit = unitOf(kind);
  const drawn = useMemo(() => (unit === null ? null : pathOf(unit, kind.k)), [unit, kind.k]);
  const cls = `fm-ring${props.nugget ? ' fm-ring-nugget' : ''}`;
  if (!drawn)
    return (
      <span className={`${cls} fm-ring-none`} style={{ width: size, height: size }} title={`${kind.n.toLocaleString('en-US')} tiles: too long to keep its word`} data-testid="fm-ring">
        {compact(kind.n)}
      </span>
    );
  const [x, y, w, h] = drawn.box;
  const pad = 0.06 * Math.max(w, h) + 0.4;
  return (
    <svg className={cls} width={size} height={size} viewBox={`${x - pad} ${y - pad} ${w + 2 * pad} ${h + 2 * pad}`} role="img" aria-label={`${kind.n} tiles`} data-testid="fm-ring">
      <path d={drawn.d} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
