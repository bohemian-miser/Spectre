/**
 * The kinds of circuit across every combination: families grouped by the
 * ring of their foundational circuit, or more coarsely by the template of
 * its breakdown, those in the most combinations first. A kind opens to the
 * families that have it, each linked to its combination.
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { nf } from '../foundations/data';
import type { CountRow } from './catalogue';
import { groupKinds, kindSymmetry, NOT_CUT, TEMPLATE_DEPTH, type FamilyRef, type GroupBy, type KindGroup, type KindsData } from './kinds';
import { Ring } from './Ring';
import { familyStatus, statusText, type StatusFile } from './status';

/** Groups drawn at first, and added with each press of More. */
const PAGE = 60;

function Template(props: { text: string }): JSX.Element {
  if (props.text === NOT_CUT) return <span className="fd-muted">over the cut&apos;s length, not cut</span>;
  return (
    <span className="fm-template">
      {props.text.split('\n').map((line, i) => (
        <span key={i}>{line}</span>
      ))}
    </span>
  );
}

/** The states of a group's families, most first: `computed to level 10 ×12`. */
function statesOf(g: KindGroup, status: StatusFile): [string, number][] {
  const n = new Map<string, number>();
  for (const f of g.families) {
    const t = statusText(familyStatus(status, f.combo, f.id));
    n.set(t, (n.get(t) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1]);
}

function Group(props: { g: KindGroup; data: KindsData; by: GroupBy; open: boolean; status: StatusFile; onToggle: () => void; onFamily: (combo: string, id: number) => void }): JSX.Element {
  const { g, data, by } = props;
  const example = g.example === null ? data.kinds[g.kinds[0]] : data.kinds[g.example];
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (props.open) ref.current?.scrollIntoView?.({ block: 'nearest' });
    // only when opened from the address or a card
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const states = statesOf(g, props.status);
  const tiles = [...new Set(g.kinds.map((k) => data.kinds[k].n))];
  // a combination with two families of one ring is listed once, linked to the first
  const chips = useMemo(() => {
    const by = new Map<string, FamilyRef & { n: number }>();
    for (const f of g.families) {
      const key = `${f.combo}/${f.kind}`;
      const c = by.get(key);
      if (c) c.n++;
      else by.set(key, { ...f, n: 1 });
    }
    return [...by.values()];
  }, [g.families]);
  return (
    <article ref={ref} className={`fm-kind${props.open ? ' fm-kind-open' : ''}`} data-testid="fm-kind" data-key={g.key} data-combos={g.combos.length} data-families={g.families.length}>
      <button type="button" className="fm-kind-head" aria-expanded={props.open} onClick={props.onToggle}>
        <Ring kind={example} size={56} />
        <span className="fm-kind-text">
          {by === 'shape' ? (
            <>
              <strong>{nf(example.n)} tiles</strong>
              <span className="fd-muted">{kindSymmetry(example)}</span>
            </>
          ) : (
            <>
              <Template text={g.key} />
              <span className="fd-muted">
                {g.kinds.length} {g.kinds.length === 1 ? 'ring' : 'rings'} · {tiles.length > 3 ? `${nf(Math.min(...tiles))} to ${nf(Math.max(...tiles))}` : tiles.map(nf).join(', ')} tiles
              </span>
            </>
          )}
        </span>
        <span className="fm-kind-n">
          <b>{g.combos.length}</b> {g.combos.length === 1 ? 'combination' : 'combinations'}
          {g.families.length !== g.combos.length ? <span className="fd-muted"> · {g.families.length} families</span> : null}
        </span>
        <span className="fm-kind-states">
          {states.map(([t, n]) => (
            <span key={t} className={`fm-state fm-state-${t.split(' ')[0]}`}>
              {t.replace(' to level ', ' to ')}
              {states.length > 1 ? ` ×${n}` : ''}
            </span>
          ))}
        </span>
      </button>
      {props.open ? (
        <div className="fm-kind-combos" data-testid="fm-kind-combos">
          {chips.map((f) => (
            <Fragment key={`${f.combo}/${f.kind}`}>
              <a
                href={`?combo=${f.combo}&family=${f.id}`}
                className="fd-digits"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                  e.preventDefault();
                  props.onFamily(f.combo, f.id);
                }}
                title={`${nf(data.kinds[f.kind].n)} tiles${f.n > 1 ? `, ${f.n} families` : ''}`}
                data-testid="fm-kind-combo"
                data-n={f.n}
              >
                {f.combo}
                {by === 'template' && g.kinds.length > 1 ? <small> {nf(data.kinds[f.kind].n)}</small> : null}
                {f.n > 1 ? <small> ×{f.n}</small> : null}
              </a>{' '}
            </Fragment>
          ))}
        </div>
      ) : null}
    </article>
  );
}

export function Kinds(props: {
  data: KindsData;
  rows: readonly CountRow[];
  by: GroupBy;
  open: string | null;
  status: StatusFile;
  onBy: (by: GroupBy) => void;
  onOpen: (key: string | null) => void;
  onFamily: (combo: string, id: number) => void;
}): JSX.Element {
  const { data, by } = props;
  const groups = useMemo(() => groupKinds(data, by), [data, by]);
  const at = props.open === null ? -1 : groups.findIndex((g) => g.key === props.open);
  const [count, setCount] = useState(PAGE);
  const shown = Math.max(count, at + 1);
  const families = useMemo(() => Object.values(data.combos).reduce((a, l) => a + l.length, 0), [data]);
  const single = groups.filter((g) => g.combos.length === 1).length;
  return (
    <div className="fm-kinds" data-testid="fm-kinds" data-by={by} data-groups={groups.length}>
      <div className="fd-filters fm-filters">
        <label>
          Group by
          <select value={by} onChange={(e) => props.onBy(e.target.value as GroupBy)} data-testid="fm-by">
            <option value="shape">ring</option>
            <option value="template">template</option>
          </select>
        </label>
        <span data-testid="fm-kinds-count">
          {nf(groups.length)} {by === 'shape' ? 'rings' : 'templates'} over {nf(families)} families of {nf(props.rows.length)} combinations · {nf(single)} in one combination only
        </span>
      </div>
      <div className="fm-kind-list">
        {groups.slice(0, shown).map((g) => (
          <Group
            key={`${by}/${g.key}`}
            g={g}
            data={data}
            by={by}
            open={g.key === props.open}
            status={props.status}
            onToggle={() => props.onOpen(g.key === props.open ? null : g.key)}
            onFamily={props.onFamily}
          />
        ))}
      </div>
      {shown < groups.length ? (
        <button type="button" className="fm-more" onClick={() => setCount(shown + PAGE)} data-testid="fm-more">
          {nf(Math.min(PAGE, groups.length - shown))} more of {nf(groups.length - shown)}
        </button>
      ) : null}
      {by === 'template' ? <p className="fd-muted">Templates at depth {TEMPLATE_DEPTH}, as on the Breakdowns page.</p> : null}
    </div>
  );
}
