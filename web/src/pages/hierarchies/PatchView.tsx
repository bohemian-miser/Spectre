/**
 * The patch a hierarchy describes (`patch.ts`), drawn the way the Explorer
 * draws the tiling, with pan and zoom: the tiles near the circuit in their
 * type colours, every tile's pairing faint in the colour of the strand it
 * lies on (grey where that strand leaves the top supertile or was not
 * followed), the circuit strong, and the outline of each supertile the
 * circuit's first tile sits in, thicker by level (the X-ray).
 *
 * With the supertiles `k` levels up drawn instead, the supertiles the circuit
 * passes through are shaded, and the result picked is drawn whole and strong
 * over the faint pairings.
 */
import { useRef, type CSSProperties, type MutableRefObject } from 'react';
import { PanZoom, type PanZoomApi } from '../../components';
import type { Camera } from '../../lib/viewport';
import { tileColor } from '../../lib/palette';
import type { Box } from '../../lib/viewport';
import { detailOf, type Passing } from './drawing';
import type { Ground, Patch } from './patch';

/** A long strand is drawn tile centre to tile centre until a tile is this many pixels wide, and curved through each tile in view from there. */
const FINE_FROM = 5;

/**
 * The strands of one kind through the supertiles left. The runs too long to
 * draw curved as a whole are drawn curved where they are in `view` once
 * `fine`, from a path worked out for a box around the view and kept until the
 * view leaves it.
 */
export function PassingPath({ p, subset, view, fine, className, stroke }: { p: Passing; subset: readonly number[]; view: Box; fine: boolean; className: string; stroke: string }): JSX.Element {
  const kept = useRef<{ p: Passing; box: Box; d: string } | null>(null);
  let long = p.coarse;
  if (fine && p.long.length) {
    const k = kept.current;
    if (!k || k.p !== p || view.min.x < k.box.min.x || view.min.y < k.box.min.y || view.max.x > k.box.max.x || view.max.y > k.box.max.y) {
      const mx = (view.max.x - view.min.x) / 2, my = (view.max.y - view.min.y) / 2;
      const box = { min: { x: view.min.x - mx, y: view.min.y - my }, max: { x: view.max.x + mx, y: view.max.y + my } };
      kept.current = { p, box, d: detailOf(p, subset, box) };
    }
    long = kept.current!.d;
  }
  return <path d={p.d + long} className={className} style={{ stroke }} data-testid="hy-passing" data-key={p.key} data-tone={stroke} data-fine={fine || !p.long.length} />;
}

export interface Above {
  /** The supertiles the circuit passes through, as one path, and the box round them. */
  readonly through: string;
  readonly box: Box | null;
  readonly passing: readonly Passing[];
}

export interface PatchViewProps {
  readonly patch: Patch;
  /** Tiles (level 0) or supertiles; null while there is nothing to draw at that level. */
  readonly ground: Ground | null;
  /** With supertiles: what the circuit leaves there. */
  readonly above: Above | null;
  tone(key: string): string;
  readonly pick: string | null;
  /** The level whose outline is lit, and the level marked as changed. */
  readonly lit: number | null;
  readonly marked?: number | null;
  readonly fitBox: Box;
  readonly fitKey: string;
  readonly subset: readonly number[];
  readonly testId: string;
  readonly apiRef?: MutableRefObject<PanZoomApi | null>;
  onCameraChange?(c: Camera): void;
  readonly label?: string;
}

const GREY = 'var(--muted)';

export function PatchView(props: PatchViewProps): JSX.Element {
  const { patch, ground, above, tone, pick, lit, marked = null, subset } = props;
  const level = ground?.level ?? 0;
  const size = ground?.size ?? 1;
  const strongChords = level === 0 && pick ? ground?.chords.find((c) => c.key === pick) : undefined;
  const picked = level > 0 && above ? above.passing.find((p) => p.key === pick) : undefined;
  // with supertiles, only the results (the strands through the supertiles the circuit passes through) are coloured
  const results = level > 0 && above ? new Set(above.passing.map((p) => p.key)) : null;
  const toneOf = (key: string, end: string): string => (end === 'circuit' && (!results || results.has(key)) ? tone(key) : GREY);
  return (
    <PanZoom className="hy-picture hy-view" fitBounds={props.fitBox} fitKey={props.fitKey} padding={0.04} maxScale={400} minScale={0.002} showControls apiRef={props.apiRef} onCameraChange={props.onCameraChange} ariaLabel={props.label ?? 'The hierarchy: wheel or pinch to zoom, drag to pan'}>
      {(api) => {
        const k = api.camera.scale || 1;
        const view = { min: { x: -api.camera.x / k, y: -api.camera.y / k }, max: { x: (api.size.width - api.camera.x) / k, y: (api.size.height - api.camera.y) / k } };
        const fine = k * size * Math.sqrt(3) >= FINE_FROM;
        const vars = {
          '--u': size,
          // a line keeps a pixel or two on screen, and never gets wider than part of a tile
          '--hy-chord': Math.max(size * 0.07, Math.min(1.1 / k, size * 0.14)),
          '--hy-edge': Math.max(size * 0.03, Math.min(0.6 / k, size * 0.08)),
          '--hy-thick': Math.max(size * (level ? 0.06 : 0.16), Math.min(2.6 / k, size * 0.3)),
          '--hy-thin': Math.max(0.08, 1.2 / k),
          '--hy-px': 1 / k,
        } as CSSProperties;
        return (
          <svg data-testid={props.testId} data-level={level} data-text={patch.text} data-scale={k} data-tile={size * Math.sqrt(3)} data-pick={pick ?? ''} style={vars}>
            <g transform={`translate(${api.camera.x} ${api.camera.y}) scale(${k})`}>
              {ground?.tiles.map((t) => <path key={t.type} d={t.d} className="hy-ground" style={{ fill: tileColor(t.type) }} />)}
              {above && <path d={above.through} className="hy-shade" data-testid="hy-through-shade" />}
              {ground?.chords.map((c) => (
                <path key={c.key} d={c.d} className={`hy-faint${toneOf(c.key, c.end) === GREY ? ' is-grey' : ''}`} style={{ stroke: toneOf(c.key, c.end) }} data-key={c.key} data-tone={toneOf(c.key, c.end)} />
              ))}
              {patch.xray.filter((x) => x.level > level).map((x) => (
                <path key={x.level} d={x.d} className={`hy-xray${x.level === lit ? ' is-lit' : ''}${x.level === marked ? ' is-marked' : ''}`} style={{ strokeWidth: (1.2 + 0.8 * x.level + (x.level === lit ? 2 : 0)) / k }} data-testid="hy-xray" data-level={x.level} data-type={x.type} />
              ))}
              {level === 0 ? (
                <>
                  <path d={patch.strand} className="hy-casing" />
                  <path d={patch.strand} className="hy-strong is-circuit" data-key={patch.key} data-testid="hy-circuit-strand" />
                </>
              ) : <path d={patch.strand} className="hy-under-circuit" data-testid="hy-circuit-strand" />}
              {strongChords && <path d={strongChords.d} className="hy-strong" style={{ stroke: tone(strongChords.key) }} data-key={strongChords.key} />}
              {picked && <PassingPath p={picked} subset={subset} view={view} fine={fine} className={`hy-strong${picked.end === 'circuit' ? '' : ' is-loose'}`} stroke={picked.end === 'circuit' ? tone(picked.key) : GREY} />}
            </g>
            {patch.xray.filter((x) => x.level > level).map((x) => (
              <g key={x.level} className={`hy-xray-tag${x.level === lit ? ' is-lit' : ''}${x.level === marked ? ' is-marked' : ''}`} transform={`translate(${api.camera.x + x.top.x * k} ${api.camera.y + x.top.y * k})`} data-level={x.level}>
                <circle r={9} />
                <text textAnchor="middle" dominantBaseline="central">{x.level}</text>
              </g>
            ))}
          </svg>
        );
      }}
    </PanZoom>
  );
}
