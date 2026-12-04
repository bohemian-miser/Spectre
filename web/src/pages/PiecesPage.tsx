/**
 * Pieces: circuits of one combination compared by the pieces their turn
 * words are cut into. The circuits and chains come from the Harmonics
 * engine; those chosen are followed tile by tile (`repeats/circuit.ts`) and
 * cut into one dictionary (`pieces/piecesJob.ts`). Each is drawn on its
 * tiles and written out layer by layer, coloured by piece (one word, one
 * colour, in every circuit) or by place (corresponding positions of
 * arrangements that have the same shape). The address names everything
 * (`?rule=023468&combo=140000001&level=7&c=5-57.6-447.7-3090&cut=longest&layer=2&colour=piece`,
 * `&apart=1` for each circuit cut alone).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { circuitHueColor } from '../core';
import { ComboPicker, type ComboChoice } from './shapes/ComboPicker';
import { CircuitTable, useThumbs } from './harmonics/ChainViews';
import { createHarmonicsClient, type CircuitInfo, type HarmonicsResult } from './harmonics/harmonicsJob';
import { EXHAUSTIVE_CAP, METHODS, run, type Cut, type Least, type Method, type Realised } from './pieces/piecesJob';
import type { LayerRow, View } from './pieces/views';
import { AddressLink } from './repeats/AddressLink';
import { MACHINE_LABEL } from './repeats/machine';
import { marked } from './repeats/program';
import { Picture, type PicturePiece } from './repeats/Picture';
import { standsFor, type Odd } from './repeats/structure';
import '../styles/shapes.css';
import '../styles/harmonics.css';
import '../styles/repeats.css';
import '../styles/pieces.css';

const nf = (n: number): string => n.toLocaleString('en-US');
const DEFAULT: ComboChoice = { subset: [0, 2, 3, 4, 6, 8], combo: '140000001', level: 7 };
const DEFAULT_CHOSEN = ['5-57', '6-447', '7-3090'];
/** Pieces listed in a row before the rest are counted. */
const ROW_CAP = 240;
/** Lines of the table of keys. */
const KEY_CAP = 40;

type Colour = 'piece' | 'place';
const keyOf = (c: { level: number; length: number }): string => `${c.level}-${c.length}`;

interface Address { choice: ComboChoice; chosen: string[] | null; method: Method; together: boolean; colour: Colour; layer: number }

function fromAddress(): Address {
  const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  const rule = q.get('rule') ?? '023468', combo = q.get('combo'), level = Number(q.get('level'));
  const named = !!combo && /^\d+$/.test(rule) && /^[0-9a-z]{9}$/.test(combo);
  const layer = Number(q.get('layer'));
  return {
    choice: named ? { subset: [...rule].map(Number), combo: combo!, level: Number.isInteger(level) && level >= 2 && level <= 12 ? level : DEFAULT.level } : DEFAULT,
    chosen: q.get('c')?.split('.').filter(Boolean) ?? (named ? null : DEFAULT_CHOSEN),
    method: METHODS.find((m) => m.id === q.get('cut'))?.id ?? 'longest',
    together: q.get('apart') !== '1',
    colour: q.get('colour') === 'place' ? 'place' : 'piece',
    layer: Number.isInteger(layer) && layer > 0 ? layer - 1 : 1,
  };
}

/** A key as the pictures, rows and tables carry it. */
const dataKey = (k: number): string | undefined => (k < 0 ? undefined : `k${k}`);

/** How a view's keys look: a colour each; by piece, a word in one circuit only is pale. */
function looks(view: View, colour: Colour): { tone: string; look: string }[] {
  return view.keys.map((k, i) => ({
    tone: circuitHueColor(i),
    look: colour === 'piece' && k.copies.length > 1 && k.copies.filter(Boolean).length < 2 ? 'pc-own' : '',
  }));
}

/**
 * Per piece of a row: the piece whose key and mark it is shown with. A piece
 * with no key, in the slice that differs, takes those of the piece that
 * stands where it does in the first slice.
 */
function shownAs(row: LayerRow, odd: Odd | null, n: number): Int32Array {
  const to = standsFor(Array.from(row.start, (start, i) => ({ start, length: row.length[i] })), odd, n);
  return to.map((j, i) => (row.key[i] < 0 && j >= 0 && row.key[j] >= 0 ? j : i));
}

function Chips(props: { row: LayerRow; view: View; look: readonly { tone: string; look: string }[]; word: string; odd: Odd | null }): JSX.Element {
  const { row, view, look, word, odd } = props;
  const n = Math.min(row.key.length, ROW_CAP);
  const as = shownAs(row, odd, word.length);
  const chips: JSX.Element[] = [];
  for (let i = 0; i < n; i++) {
    const k = row.key[as[i]], len = row.length[i];
    if (as[i] !== i) {
      const from = (t: number): number => (t - row.start[i] + word.length) % word.length;
      chips.push(
        <span key={i} className={`pc-chip ${look[k].look}`} data-key={dataKey(k)} style={{ '--tone': look[k].tone } as CSSProperties}>
          {marked(view.keys[k].name, row.mark[as[i]])}<small>{len}</small><i className="rp__mark rp__mark--differs" /><small>{odd!.off.filter((t) => from(t) < len).length}</small>
        </span>,
      );
    } else if (k < 0) {
      const text = len <= 4 ? (word + word).slice(row.start[i], row.start[i] + len) : '·';
      chips.push(<span key={i} className="pc-chip rp-none">{text}{len > 4 && <small>{len}</small>}</span>);
    } else {
      chips.push(
        <span key={i} className={`pc-chip ${look[k].look}`} data-key={dataKey(k)} style={{ '--tone': look[k].tone } as CSSProperties}>
          {marked(view.keys[k].name, row.mark[i])}<small>{len}</small>
        </span>,
      );
    }
  }
  return (
    <div className="pc-chips">
      {chips}
      {row.key.length > n && <span className="shapes-note">… {nf(row.key.length - n)} more</span>}
    </div>
  );
}

export default function PiecesPage(props: { forceSync?: boolean }): JSX.Element {
  const first = useMemo(fromAddress, []);
  const client = useRef(createHarmonicsClient({ forceSync: props.forceSync }));
  const [choice, setChoice] = useState<ComboChoice>(first.choice);
  const [result, setResult] = useState<HarmonicsResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The circuits chosen, by `keyOf`; null until the first result picks a chain. */
  const [chosen, setChosen] = useState<readonly string[] | null>(first.chosen);
  const [method, setMethod] = useState<Method>(first.method);
  const [together, setTogether] = useState(first.together);
  const [colour, setColour] = useState<Colour>(first.colour);
  const [layer, setLayer] = useState(first.layer);
  const [realised, setRealised] = useState<{ key: string; members: readonly Realised[] } | null>(null);
  const [cut, setCut] = useState<{ key: string; cut: Cut } | null>(null);
  const [cutError, setCutError] = useState<string | null>(null);
  const [hot, setHot] = useState<{ key: string; from: 'picture' | 'row' } | null>(null);
  const thumbs = useThumbs(client.current, result);
  const body = useRef<HTMLDivElement | null>(null);

  const live = useRef(0);
  const ask = (go: () => Promise<HarmonicsResult>): void => {
    const n = ++live.current;
    setBusy(true);
    setError(null);
    go()
      .then((r) => {
        if (n !== live.current) return;
        setResult(r);
        // nothing chosen yet: the first chain of two or more, else the longest circuit
        setChosen((c) => c ?? (r.chains.find((ch) => ch.members.length > 1)?.members ?? [r.circuits.length - 1]).filter((i) => i >= 0).map((i) => keyOf(r.circuits[i])));
      })
      .catch((e: unknown) => n === live.current && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => n === live.current && setBusy(false));
  };
  useEffect(() => {
    ask(() => client.current.start({ family: 'hex', ...choice }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choice]);
  useEffect(() => () => client.current.dispose(), []);

  /** The circuits chosen that the result holds, shortest first. */
  const members = useMemo(() => {
    if (!result || !chosen) return [];
    const want = new Set(chosen);
    return result.circuits.map((c, i) => ({ c, i })).filter((x) => want.has(keyOf(x.c)));
  }, [result, chosen]);
  const pick = (i: number, shift: boolean): void => {
    if (!result) return;
    const key = keyOf(result.circuits[i]);
    if (shift) setChosen((c) => ((c ?? []).includes(key) ? (c ?? []).filter((k) => k !== key) : [...(c ?? []), key]));
    else setChosen((result.chains.find((ch) => ch.members.includes(i))?.members ?? [i]).map((m) => keyOf(result.circuits[m])));
  };

  const realiseKey = `${choice.subset.join('')} ${choice.combo} ${members.map((m) => keyOf(m.c)).join(' ')}`;
  useEffect(() => {
    if (!members.length) return;
    const asked = members.map(({ c }: { c: CircuitInfo }) => ({ level: c.level, length: c.length, root: c.type, id: c.first.path.map((p) => p[1]).join('.') }));
    const job = run({ type: 'realise', subset: choice.subset, combo: choice.combo, asked }, (r) => {
      if (r.type === 'realised') setRealised({ key: realiseKey, members: r.members });
      else if (r.type === 'error') setError(r.error);
    });
    return () => job.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realiseKey]);
  const drawn = realised && realised.key === realiseKey ? realised.members : null;
  /** The circuits drawn, which are the ones cut. */
  const shown = useMemo(() => (drawn ? drawn.flatMap((r, j) => (r.drawn ? [{ drawn: r.drawn, c: members[j].c }] : [])) : []), [drawn, members]);

  const cutKey = `${realiseKey} ${method} ${together}`;
  useEffect(() => {
    if (!shown.length) return;
    setCutError(null);
    const spans = shown.map((s) => Math.hypot(s.drawn.box.max.x - s.drawn.box.min.x, s.drawn.box.max.y - s.drawn.box.min.y) / 1.7);
    const job = run({ type: 'cut', words: shown.map((s) => s.drawn.word), method, together, spans }, (r) => {
      if (r.type === 'cut') setCut({ key: cutKey, cut: r.cut });
      else if (r.type === 'error') setCutError(r.error);
    });
    return () => job.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cutKey, shown]);
  const now = cut && cut.key === cutKey ? cut.cut : null;
  // few enough tiles: the least cost by trying every dictionary, beside the methods
  const [least, setLeast] = useState<{ key: string; least: Least } | null>(null);
  const few = shown.length > 0 && shown.reduce((n, s) => n + s.drawn.word.length, 0) <= EXHAUSTIVE_CAP;
  useEffect(() => {
    if (!few) return;
    const job = run({ type: 'least', words: shown.map((s) => s.drawn.word) }, (r) => r.type === 'least' && setLeast({ key: realiseKey, least: r.least }));
    return () => job.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [few, realiseKey, shown]);
  const leastNow = few ? (least && least.key === realiseKey ? least.least : 'working') : null;
  const view = now ? now.views[colour] : null;
  const layers = view?.rows[0]?.length ?? 0;
  const at = Math.min(layer, Math.max(0, layers - 1));
  const look = useMemo(() => (view ? looks(view, colour) : []), [view, colour]);

  useEffect(() => {
    if (typeof history === 'undefined' || !result || !chosen) return;
    const q = new URLSearchParams({ rule: choice.subset.join(''), combo: choice.combo, level: String(result.level), c: chosen.join('.'), cut: method, layer: String(at + 1), colour });
    if (!together) q.set('apart', '1');
    history.replaceState(null, '', `${location.pathname}?${q}`);
  }, [choice, result, chosen, method, together, colour, at]);

  const over = useCallback((e: { target: EventTarget }) => {
    const el = (e.target as Element).closest?.('[data-key]');
    const key = el?.getAttribute('data-key') ?? null;
    const from = el?.closest('svg') ? 'picture' : 'row';
    setHot((h) => (key === null || key === 'none' ? null : h && h.key === key ? h : { key, from }));
  }, []);
  // a piece pointed at in a picture: its first copy is brought into sight in every row
  useEffect(() => {
    if (!hot || hot.from !== 'picture') return;
    for (const box of body.current?.querySelectorAll<HTMLElement>('.pc-chips') ?? []) {
      const chip = box.querySelector<HTMLElement>(`[data-key="${hot.key}"]`);
      if (!chip) continue;
      const top = chip.offsetTop - box.offsetTop;
      if (top < box.scrollTop || top + chip.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - box.clientHeight / 3);
    }
  }, [hot]);

  const cutShown = useMemo(
    () =>
      view &&
      shown.map((_, j) => {
        const row = view.rows[j][at];
        const as = shownAs(row, now?.odd[j] ?? null, shown[j].drawn.word.length);
        return Array.from(as, (a, i): PicturePiece => { const k = row.key[a]; return { start: row.start[i], length: row.length[i], key: dataKey(k) ?? 'none', tone: k < 0 ? null : look[k].tone, look: k < 0 ? undefined : look[k].look }; });
      }),
    [view, now, shown, at, look],
  );
  const pictures = useMemo(
    () =>
      view &&
      cutShown &&
      shown.map((s, j) => {
        const pieces = cutShown[j];
        const k = hot ? Number(hot.key.slice(1)) : -1;
        const spots = k >= 0 && k < view.keys.length ? view.keys[k].at[j] : null;
        const lit: PicturePiece[] = [];
        for (let i = 0; spots && i < spots.length; i += 2) lit.push({ start: spots[i], length: spots[i + 1], key: hot!.key, tone: look[k].tone });
        return <Picture key={keyOf(s.c)} drawn={s.drawn} pieces={pieces} lit={lit} differs={now?.odd[j]?.off} boundaryFrom={null} merge testId="pc-picture" />;
      }),
    [view, now, shown, cutShown, look, hot],
  );
  const rows = useMemo(
    () =>
      view &&
      Array.from({ length: layers }, (_, l) =>
        shown.map((s, j) => (
          <div key={`${l} ${j}`} className={`pc-row${l === at ? ' is-drawn' : ''}`} data-testid="pc-row" data-layer={l + 1}>
            <button type="button" className="pc-row__head" onClick={() => setLayer(l)}>layer {l + 1} · {nf(view.rows[j][l].key.length)} piece{view.rows[j][l].key.length === 1 ? '' : 's'}</button>
            <Chips row={view.rows[j][l]} view={view} look={look} word={s.drawn.word} odd={now?.odd[j] ?? null} />
          </div>
        )),
      ),
    [view, now, shown, layers, at, look],
  );
  const listed = useMemo(() => {
    if (!view) return [];
    const all = view.keys.map((k, i) => ({ k, i })).filter(({ k }) => colour === 'place' || k.copies.filter(Boolean).length > 1);
    return colour === 'piece' ? all.sort((x, y) => Math.max(...y.k.length) - Math.max(...x.k.length)) : all;
  }, [view, colour]);
  const cols = { gridTemplateColumns: `repeat(${Math.max(1, shown.length)}, minmax(0, 1fr))` };
  const missing = drawn ? drawn.flatMap((r, j) => (r.error ? [`${nf(members[j].c.length)} at level ${members[j].c.level}: ${r.error}`] : [])) : [];

  return (
    <div className="shapes-page harm-page pc" data-testid="pieces-page">
      <h1>Pieces</h1>
      <ComboPicker busy={busy} onAdd={(c) => { setChosen(null); setChoice(c); }} levels="any" verb="Read" initialLevel={choice.level} initialCombo={choice.combo} initialRule={choice.subset.join('')} />
      {error ? <p className="shapes-note">Could not compute: {error}</p> : null}
      {busy && !result ? <p className="shapes-note">Computing…</p> : null}
      {result ? (
        <section>
          <div className="shapes-controls">
            <span className="shapes-note">{choice.subset.join('')} · {choice.combo} to level {result.level}: {nf(result.circuits.length)} circuits</span>
            <button type="button" disabled={busy} onClick={() => ask(() => client.current.next())} data-testid="pc-next">{busy ? 'Computing…' : `Next level (${result.level + 1})`}</button>
          </div>
          <CircuitTable r={result} thumbs={thumbs} selected={members.map((m) => m.i)} onPick={pick} plain={(c) => `${nf(c.length)} tiles, level ${c.level}. Click for its chain; shift-click to add or remove it.`} />
        </section>
      ) : null}
      {missing.map((m) => <p key={m} className="shapes-note" data-testid="pc-missing">{m}</p>)}
      {shown.length ? (
        <section className="pc-body" ref={body} onMouseOver={over} onMouseLeave={() => setHot(null)}>
          {hot && <style>{`.pc-body [data-key]:not([data-key="${hot.key}"]) { opacity: 0.18; } .pc-body .rp-none:not([data-key]) { opacity: 0.18; }`}</style>}
          <div className="shapes-controls pc-bar">
            <span role="radiogroup" aria-label="Cut">
              {METHODS.map((m) => (
                <label key={m.id}><input type="radio" name="pc-cut" checked={method === m.id} onChange={() => setMethod(m.id)} data-testid={`pc-cut-${m.id}`} /> {m.name}</label>
              ))}
            </span>
            <span role="radiogroup" aria-label="Cut together or alone">
              <label><input type="radio" name="pc-together" checked={together} onChange={() => setTogether(true)} data-testid="pc-together" /> together</label>
              <label><input type="radio" name="pc-together" checked={!together} onChange={() => setTogether(false)} data-testid="pc-apart" /> each alone</label>
            </span>
            <span role="radiogroup" aria-label="Colour">
              <label><input type="radio" name="pc-colour" checked={colour === 'piece'} onChange={() => setColour('piece')} data-testid="pc-colour-piece" /> by piece</label>
              <label><input type="radio" name="pc-colour" checked={colour === 'place'} onChange={() => setColour('place')} data-testid="pc-colour-place" /> by place</label>
            </span>
            {now && <a href={now.all} target="_blank" rel="noreferrer" data-testid="pc-hexturtle-all">all in hexturtle</a>}
            {now?.machineAll && <a href={now.machineAll} target="_blank" rel="noreferrer" data-testid="pc-hexmachine-all">all in hexmachine</a>}
          </div>
          {cutError ? <p className="shapes-note" data-testid="pc-cut-error">{cutError}</p> : null}
          {!now && !cutError ? <p className="shapes-note">Cutting…</p> : null}
          {view && now ? (
            <>
              <div className="rp__layers pc-layers" role="group" aria-label="Layer">
                layer
                {Array.from({ length: layers }, (_, i) => (
                  <button key={i} type="button" aria-pressed={i === at} onClick={() => setLayer(i)} data-testid={`pc-layer-${i + 1}`}>{i + 1}</button>
                ))}
              </div>
              <div className="pc-cols" style={cols}>
                {shown.map((s, j) => (
                  <div key={keyOf(s.c)} className="pc-head">
                    {nf(s.c.length)} tiles · level {s.c.level} · <a href={now.links[j]} target="_blank" rel="noreferrer" data-testid="pc-hexturtle">hexturtle</a>
                    {now.machines[j] && <> · <a href={now.machines[j]!} target="_blank" rel="noreferrer" data-testid="pc-hexmachine">{MACHINE_LABEL.pieces}</a></>}
                    <AddressLink drawn={s.drawn} testId="pc-address" before=" · " />
                  </div>
                ))}
                {pictures}
              </div>
              <h2>Rows of pieces</h2>
              <div className="pc-cols pc-rows" style={cols} data-testid="pc-rows">{rows}</div>
              <h2>{colour === 'piece' ? 'Pieces in more than one circuit' : 'Places that correspond'}</h2>
              {listed.length ? (
                <div className="shapes-tablewrap">
                  <table className="shapes-table pc-keys" data-testid="pc-keys">
                    <thead>
                      <tr><th>{colour}</th>{shown.map((s) => <th key={keyOf(s.c)}>{nf(s.c.length)}: tiles × copies</th>)}</tr>
                    </thead>
                    <tbody>
                      {listed.slice(0, KEY_CAP).map(({ k, i }) => (
                        <tr key={i} data-key={dataKey(i)} style={{ '--tone': look[i].tone } as CSSProperties}>
                          <td><span className="rp__swatch" /> {k.name}</td>
                          {k.copies.map((c, j) => <td key={j}>{c ? `${nf(k.length[j])} × ${nf(c)}` : ''}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {listed.length > KEY_CAP && <p className="shapes-note">… {nf(listed.length - KEY_CAP)} more</p>}
                </div>
              ) : (
                <p className="shapes-note" data-testid="pc-no-keys">none</p>
              )}
              <h2>Size</h2>
              <div className="shapes-tablewrap">
                <table className="shapes-table" data-testid="pc-sizes">
                  <thead>
                    <tr><th>circuit</th><th>tiles</th><th>symbols</th><th>pieces</th><th>bits alone</th><th>symbols added</th><th>bits given those before</th><th>new pieces</th><th>machine rows</th><th>rows those before use</th><th>rows only it uses</th></tr>
                  </thead>
                  <tbody>
                    {now.sizes.map((s, j) => (
                      <tr key={j}>
                        <td>{nf(shown[j].c.length)}</td><td>{nf(s.tiles)}</td><td>{nf(s.symbols)}</td><td>{nf(s.pieces)}</td><td>{nf(Math.round(s.bits))}</td><td>{nf(s.added)}</td><td>{nf(Math.round(s.given))}</td><td>{nf(s.fresh)}</td>
                        {now.rows ? <><td>{nf(now.rows[j].rows)}</td><td>{nf(now.rows[j].before)}</td><td>{nf(now.rows[j].own)}</td></> : <td colSpan={3} />}
                      </tr>
                    ))}
                    {leastNow === 'working' && <tr><td>least, trying every dictionary…</td><td colSpan={10} /></tr>}
                    {leastNow && leastNow !== 'working' && (
                      <tr data-testid="pc-least">
                        <td>{leastNow.complete ? 'least, every dictionary tried' : 'least of the dictionaries tried'}</td><td /><td>{nf(leastNow.symbols)}</td><td>{nf(leastNow.pieces)}</td><td>{nf(Math.round(leastNow.bits))}</td><td colSpan={6} />
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <p className="shapes-note">bits = symbols × log2(3 + 4 × pieces); a symbol is a letter, a piece or a repeat count.</p>
            </>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
