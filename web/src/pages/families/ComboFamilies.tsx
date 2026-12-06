/**
 * One combination's families, a card each: its foundational circuit's ring,
 * its harmonics by level, its share of chords by the level built, what is
 * known, how many combinations have its kind, and links to the pages that
 * show it in detail. A ring too long to keep its word is drawn from a build
 * (`foundations/drawings.ts`).
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { navHref, navItem } from '../../lib/siteNav';
import { harmonicsHref, nf, pct, subsetOf, RULE } from '../foundations/data';
import type { DrawClient, Drawing } from '../foundations/drawings';
import { Glyph } from '../foundations/Glyph';
import type { PageCombo } from '../foundations/pageData';
import { familiesIn, type CountRow, type FamilyInfo } from './catalogue';
import { kindsIn, type KindsData } from './kinds';
import { Ring } from './Ring';
import { comboStatus, familyStatus, statusText, statusTitle, type StatusFile } from './status';

const base = (): string => import.meta.env.BASE_URL;
const page = (id: string, q: Record<string, string | number>): string =>
  `${navHref(navItem(id)!, base())}?${new URLSearchParams(Object.fromEntries(Object.entries(q).map(([k, v]) => [k, String(v)])))}`;
/** The Repeats and Hierarchies pages find a circuit by its tiles in a supertile of levels 2 to 7. */
const findLevel = (level: number): number => Math.min(7, Math.max(2, level));

export const foundationsHref = (combo: string, id: number): string => page('foundations', { combo, circuit: id });

function Card(props: {
  data: PageCombo;
  f: FamilyInfo;
  kindIndex: number | undefined;
  kinds: KindsData | null;
  /** Combinations with this family's kind. */
  shared: number;
  status: StatusFile;
  drawing: Drawing | undefined;
  selected: boolean;
  onKind: (kind: number) => void;
  onSelect: () => void;
}): JSX.Element {
  const { data, f, kinds } = props;
  const { kindIndex } = props;
  const kind = kindIndex === undefined ? undefined : kinds!.kinds[kindIndex];
  const s = familyStatus(props.status, data.combo, f.id);
  const built = f.members.filter((m) => !m.predicted);
  const harmonicsLevel = built.length ? built[built.length - 1].level : Math.min(f.level + 2, data.levels);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (props.selected) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [props.selected]);
  return (
    <article
      ref={ref}
      className={`fd-card fm-card${props.selected ? ' fd-card-on' : ''}`}
      onClick={props.onSelect}
      data-testid="fm-card"
      data-id={f.id}
      data-tiles={f.tiles}
      data-level={f.level}
      data-nugget={f.nugget ? 1 : 0}
      data-share={f.share}
      data-kind={kindIndex ?? ''}
    >
      {kind && (kind.w !== undefined || !props.drawing) ? <Ring kind={kind} size={84} nugget={f.nugget} /> : <span className={f.nugget ? 'fm-glyph-nugget' : undefined}><Glyph drawing={props.drawing} size={84} /></span>}
      <div className="fd-card-text">
        <div className="fd-card-head">
          <strong>{nf(f.tiles)} tiles</strong>
          <span className={f.nugget ? 'fm-tag fm-tag-nugget' : 'fm-tag'}>{f.nugget ? 'nugget' : 'chain'}</span>
        </div>
        <div className="fd-muted">
          level {f.level} · {nf(f.places)} {f.places === 1 ? 'place' : 'places'}
        </div>
        {f.members.length ? (
          <div className="fm-members" data-testid="fm-members">
            {f.members.map((m, i) => (
              <Fragment key={i}>
                <span className={m.predicted ? 'fd-m-predicted' : undefined} title={`${nf(m.tiles)} tiles, level ${m.level}${m.predicted ? ', predicted above the build' : ''}`} data-level={m.level} data-tiles={m.tiles}>
                  <span className="fd-arrow">→</span>
                  {nf(m.tiles)}
                  <small> L{m.level}</small>
                  {m.predicted ? '?' : ''}
                </span>{' '}
              </Fragment>
            ))}
          </div>
        ) : null}
        <div className="fm-facts">
          <span title={`share of chords on this family by level ${data.levels + 1}`} data-testid="fm-share">
            {pct(f.share)} of chords
          </span>
          <span className={`fm-state fm-state-${s.state}`} title={statusTitle(s)}>
            {statusText(s)}
          </span>
        </div>
        {kindIndex !== undefined ? (
          <button
            type="button"
            className="fm-kind-link"
            onClick={(e) => {
              e.stopPropagation();
              props.onKind(kindIndex);
            }}
            title="Every combination with a family of this ring"
            data-testid="fm-kind-link"
          >
            {props.shared === 1 ? 'this combination only' : `in ${props.shared} combinations`}
          </button>
        ) : null}
        <div className="fd-links" onClick={(e) => e.stopPropagation()}>
          <a href={foundationsHref(data.combo, f.id)}>Foundations</a>
          <a href={harmonicsHref(base(), data.combo, harmonicsLevel, data.rule, { level: f.level, length: f.tiles })}>Harmonics</a>
          <a href={page('repeats', { rule: data.rule, combo: data.combo, level: findLevel(f.level), tiles: f.tiles })}>Repeats</a>
          <a href={page('hierarchies', { rule: data.rule, combo: data.combo, level: findLevel(f.level), tiles: f.tiles })}>Hierarchies</a>
        </div>
      </div>
    </article>
  );
}

export function ComboFamilies(props: {
  data: PageCombo;
  row: CountRow | undefined;
  kinds: KindsData | null;
  /** Per kind, the combinations with a family of it. */
  combosOfKind: ReadonlyMap<number, number>;
  status: StatusFile;
  client: DrawClient;
  family: number | null;
  onFamily: (id: number | null) => void;
  onKind: (kind: number) => void;
}): JSX.Element {
  const { data, row, kinds } = props;
  const families = useMemo(() => familiesIn(data), [data]);
  const s = comboStatus(props.status, data.combo);
  // the families whose ring is too long to keep its word are drawn from a build
  const kindOf = useMemo(() => (kinds ? kindsIn(kinds, data.combo) : new Map<number, number>()), [kinds, data.combo]);
  const undrawn = useMemo(() => (kinds ? data.found.filter(([id]) => kindOf.has(id) && kinds.kinds[kindOf.get(id)!].w === undefined) : []), [data, kinds, kindOf]);
  const [drawings, setDrawings] = useState<{ combo: string; byId: Map<number, Drawing> } | null>(null);
  const [drawError, setDrawError] = useState<string | null>(null);
  useEffect(() => {
    if (!undrawn.length) return;
    let on = true;
    setDrawError(null);
    props.client
      .draw({ subset: subsetOf(data.rule), combo: data.combo, want: undrawn.map(([id, level, length, fams, , , , place]) => ({ id, place, level, length, family: fams.split(' ')[0] })) })
      .then((ds) => on && setDrawings({ combo: data.combo, byId: new Map(ds.map((d) => [d.id, d])) }))
      .catch((e: unknown) => on && setDrawError(e instanceof Error ? e.message : String(e)));
    return () => {
      on = false;
    };
  }, [undrawn, data, props.client]);
  const byId = drawings?.combo === data.combo ? drawings.byId : null;
  const total = families.reduce((a, f) => a + f.share, 0);
  const keys: [string, string | number, string?][] = [
    ['Found by the level-9 sweep', families.length, 'families: two circuit words closing in one place are read as one, so this is a floor'],
    ['Words missed', s.missedWords ?? 'not yet counted', 'circuit words born here that name no place of the sweep'],
    ['Chains / nuggets', `${families.filter((f) => !f.nugget).length} / ${families.filter((f) => f.nugget).length}`],
    [`Known by ${data.levels + 1}`, pct(total), `share of chords on these families by level ${data.levels + 1}, exact`],
    ['Last new', data.lastNew, 'highest level a family first closes at'],
    ['First', data.floor, 'level the first circuit closes at'],
  ];
  return (
    <section className="fd-combo fm-combo" data-testid="fm-combo" data-combo={data.combo} aria-labelledby="fm-combo-title">
      <header className="fd-combo-head">
        <div className="fd-combo-title">
          <h2 id="fm-combo-title">
            {data.combo} <span className="fd-muted">rule {data.rule === RULE ? RULE : data.rule}</span>
          </h2>
          <nav className="fd-links fd-combo-links" aria-label="Open the combination">
            <a href={page('foundations', { combo: data.combo })}>Foundations</a>
            <a href={harmonicsHref(base(), data.combo, Math.min(data.levels, data.lastNew + 2), data.rule)}>Harmonics</a>
          </nav>
        </div>
        <dl className="fd-keys" data-testid="fm-summary">
          {keys.map(([k, v, title]) => (
            <div key={k} title={title}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
          <div title={statusTitle(s)}>
            <dt>Status</dt>
            <dd className={`fm-state fm-state-${s.state}`} data-testid="fm-combo-status">
              {statusText(s)}
            </dd>
          </div>
        </dl>
        {row?.weak.length ? (
          <ul className="fm-weak-list" data-testid="fm-weak">
            {row.weak.map((w) => (
              <li key={w}>
                <i className="fd-dot fm-flag" /> {w}
              </li>
            ))}
          </ul>
        ) : null}
      </header>
      {drawError ? <p className="fd-muted">Could not draw: {drawError}</p> : null}
      <div className="fd-grid-cards fm-cards" data-testid="fm-cards">
        {families.map((f) => {
          const k = kindOf.get(f.id);
          return (
            <Card
              key={f.id}
              data={data}
              f={f}
              kindIndex={k}
              kinds={kinds}
              shared={k === undefined ? 0 : (props.combosOfKind.get(k) ?? 0)}
              status={props.status}
              drawing={byId?.get(f.id)}
              selected={props.family === f.id}
              onKind={props.onKind}
              onSelect={() => props.onFamily(props.family === f.id ? null : f.id)}
            />
          );
        })}
      </div>
    </section>
  );
}
