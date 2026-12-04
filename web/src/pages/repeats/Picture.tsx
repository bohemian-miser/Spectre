/**
 * A circuit drawn on its tiles in the shared pan and zoom surface, cut into
 * pieces. A piece's colour arrives as `--tone`; pieces with one `key` are
 * copies, and carry it as `data-key` for the page to light.
 *
 * A cut is a dot where the strand enters the piece. With `marks`, the dot
 * says what holds the cut (`structure.ts`): solid where a repeat ends or a
 * piece meets its backwards copy, small between copies in a row, a ring
 * where the cut could slide, with a band along the tiles it could slide to.
 * `runs` are drawn as a band under the strand with a tick at each unit.
 * `differs` are tiles filled dark under their piece: where a slice is not
 * the copy of the others that its colour says it is.
 */
import { useMemo, type CSSProperties } from 'react';
import { PanZoom } from '../../components';
import type { Drawn } from './repeatsJob';

export interface PicturePiece {
  /** First tile, as an index round the circuit, and tiles. */
  readonly start: number;
  readonly length: number;
  readonly key: string;
  /** Its colour; null for the page's muted one. */
  readonly tone: string | null;
  /** Extra class names for its group. */
  readonly look?: string;
}

/** What holds the cut at a tile, and how many tiles earlier or later it could be. */
export interface PictureMark {
  readonly at: number;
  readonly kind: 'end' | 'axis' | 'row' | 'slides';
  readonly left: number;
  readonly right: number;
}

export interface PictureRun { readonly start: number; readonly length: number; readonly unit: number }

export function Picture(props: {
  drawn: Drawn;
  pieces: readonly PicturePiece[];
  /** Supertile boundaries from this level up; null for none. */
  boundaryFrom: number | null;
  /** One group per key rather than per piece: fewer elements for a long circuit. */
  merge?: boolean;
  /** Pieces drawn over the rest, whatever the cut shown: the copies of the piece pointed at. */
  lit?: readonly PicturePiece[];
  /** The cuts by what holds them, in place of a dot per piece. */
  marks?: readonly PictureMark[];
  runs?: readonly PictureRun[];
  /** Tiles marked as differing, as indices round the circuit. */
  differs?: readonly number[];
  testId?: string;
}): JSX.Element {
  const { drawn, pieces, boundaryFrom, merge, lit, marks, runs, differs } = props;
  const n = drawn.word.length;
  /** The strand through `length` tiles from `start`, as one path. */
  const strandOf = (start: number, length: number): string => {
    let d = '';
    for (let k = 0; k < length; k++) {
      const t = (((start + k) % n) + n) % n;
      d += k ? drawn.strands[t].replace(/^M \S+ \S+ /, ' ') : drawn.strands[t];
    }
    return d;
  };
  /** A dot where the strand enters a tile. */
  const dotAt = (tile: number): string => { const m = /^M (\S+) (\S+)/.exec(drawn.strands[((tile % n) + n) % n]); return m ? `M${m[1]} ${m[2]}h0` : ''; };
  const groupsOf = (pieces: readonly PicturePiece[], merge: boolean | undefined, extra: string): JSX.Element[] => {
    const out = new Map<string, { piece: number; of: PicturePiece; tiles: string; strand: string }>();
    pieces.forEach((p, i) => {
      const id = merge ? p.key : String(i);
      let g = out.get(id);
      if (!g) out.set(id, (g = { piece: i, of: p, tiles: '', strand: '' }));
      for (let k = 0; k < p.length; k++) {
        const t = (p.start + k) % n;
        g.tiles += drawn.outlines[t];
        g.strand += k ? drawn.strands[t].replace(/^M \S+ \S+ /, ' ') : drawn.strands[t];
      }
    });
    return [...out.values()].map((g) => (
      <g key={g.piece} data-piece={merge ? undefined : g.piece} data-key={g.of.key} className={`rp__piece${extra}${g.of.tone === null ? ' rp-none' : ''}${g.of.look ? ` ${g.of.look}` : ''}`} style={g.of.tone === null ? undefined : ({ '--tone': g.of.tone } as CSSProperties)}>
        <path d={g.tiles} className="rp__tiles" />
        <path d={g.strand} className="rp__strand" />
      </g>
    ));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const groups = useMemo(() => groupsOf(pieces, merge, ''), [drawn, pieces, n, merge]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const over = useMemo(() => (lit?.length ? groupsOf(lit, true, ' rp__lit') : null), [drawn, lit, n]);
  // a cut: the first tile of each piece, marked where the strand enters it
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cuts = useMemo(() => (pieces.length < 2 || marks ? '' : pieces.map((p) => dotAt(p.start)).join('')), [drawn, pieces, marks]);
  const held = useMemo(() => {
    if (!marks) return null;
    const dots = (kinds: readonly string[]): string => marks.filter((m) => kinds.includes(m.kind)).map((m) => dotAt(m.at)).join('');
    // a set of cuts that slides all the way round has no band: it would cover the circuit
    const bands = marks.filter((m) => m.kind === 'slides' && m.left + m.right < n).map((m) => strandOf(m.at - m.left, m.left + m.right)).join('');
    return { fixed: dots(['end', 'axis']), row: dots(['row']), free: dots(['slides']), bands };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn, marks]);
  const runBands = useMemo(
    () => runs && { bands: runs.map((r) => strandOf(r.start, Math.min(r.length, n))).join(''), ticks: runs.map((r) => Array.from({ length: Math.floor(Math.min(r.length, n) / r.unit) + 1 }, (_, j) => dotAt(r.start + j * r.unit)).join('')).join('') },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drawn, runs],
  );
  const off = useMemo(() => (differs?.length ? differs.map((t) => drawn.outlines[t]).join('') : null), [drawn, differs]);
  const bounds = useMemo(
    () => boundaryFrom !== null && drawn.boundaries.map((d, level) => (level >= boundaryFrom && d ? <path key={level} d={d} className="rp__boundary" strokeWidth={0.07 + 0.04 * (level - boundaryFrom)} /> : null)),
    [drawn, boundaryFrom],
  );

  return (
    <PanZoom className="rp__picture" fitBounds={drawn.box} fitKey={`${drawn.choice.combo}/${drawn.choice.level}/${n}`} padding={0.02} maxScale={200} showControls ariaLabel="Circuit: wheel or pinch to zoom, drag to pan">
      {(api) => {
        const k = api.camera.scale || 1;
        // strands at least 2 px wide, cut marks at least 7 px, however far out the view is
        const strand = Math.min(0.5, Math.max(0.2, 2.2 / k));
        return (
          <svg data-testid={props.testId ?? 'rp-picture'} style={{ ['--rp-strand' as string]: strand, ['--rp-cut' as string]: Math.max(strand * 1.8, 7 / k) }}>
            <g transform={`translate(${api.camera.x} ${api.camera.y}) scale(${k})`}>
              <path d={drawn.near} className="rp__near" />
              {runBands && <path d={runBands.bands} className="rp__run" />}
              {held && <path d={held.bands} className="rp__slack" />}
              {off && <path d={off} className="rp__differs" data-testid="rp-differs" />}
              {groups}
              {bounds}
              {runBands && <path d={runBands.ticks} className="rp__cuts rp__cuts--tick" />}
              <path d={cuts} className="rp__cuts" />
              {held && (
                <>
                  <path d={held.row} className="rp__cuts rp__cuts--row" />
                  <path d={held.fixed} className="rp__cuts" />
                  <path d={held.free} className="rp__cuts rp__cuts--ring" />
                  <path d={held.free} className="rp__cuts rp__cuts--hole" />
                </>
              )}
              {over}
            </g>
          </svg>
        );
      }}
    </PanZoom>
  );
}
