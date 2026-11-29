/**
 * A circuit drawn on its tiles in the shared pan and zoom surface, cut into
 * pieces. A piece's colour arrives as `--tone`; pieces with one `key` are
 * copies, and carry it as `data-key` for the page to light.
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

export function Picture(props: {
  drawn: Drawn;
  pieces: readonly PicturePiece[];
  /** Supertile boundaries from this level up; null for none. */
  boundaryFrom: number | null;
  /** One group per key rather than per piece: fewer elements for a long circuit. */
  merge?: boolean;
  /** Pieces drawn over the rest, whatever the cut shown: the copies of the piece pointed at. */
  lit?: readonly PicturePiece[];
  testId?: string;
}): JSX.Element {
  const { drawn, pieces, boundaryFrom, merge, lit } = props;
  const n = drawn.word.length;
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
  const cuts = useMemo(
    () => (pieces.length < 2 ? '' : pieces.map((p) => { const m = /^M (\S+) (\S+)/.exec(drawn.strands[p.start]); return m ? `M${m[1]} ${m[2]}h0` : ''; }).join('')),
    [drawn, pieces],
  );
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
              {groups}
              {bounds}
              <path d={cuts} className="rp__cuts" />
              {over}
            </g>
          </svg>
        );
      }}
    </PanZoom>
  );
}
