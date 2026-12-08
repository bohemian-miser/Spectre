/**
 * Pick a strand from the Explorer's infinite view of the hexagons
 * (`InfiniteCanvas`, the same world, seed and drawing as the Explorer's
 * infinite mode): tile fills off, every closed circuit on screen in its
 * own colour, a tapped strand traced and followed. The tap names the
 * strand by the tile it starts in and the edge it enters by (`locate.ts`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_INSTANCE_BUDGET, TILE_NAMES, TILE_PALETTES, circuitHueRgb, comboToMatchingIndices, leafOrder, type Rgb } from '../../core';
import { INFINITE_SEED, locateTraceStart } from '../explorer/locate';
import { createCamera, type MapCamera } from '../map/camera';
import { buildLeafChordTable } from '../map/chords';
import { InfiniteCanvas, type InfiniteCanvasApi, type InfiniteCanvasStatus } from '../map/InfiniteCanvas';
import type { MapRenderStyle } from '../map/rendererTypes';
import { ViewportTools } from '../map/ViewportTools';
import { LIGHT_LINE_COLOR } from '../map/webglRenderer';
import '../../styles/map.css';

type Seed = readonly [number, number, number, number];

export interface PickedTile {
  /** slot path from the world's ancestor at level `path.length` */
  readonly path: readonly number[];
  readonly edge: number;
}

/**
 * A colour per circuit length, shared by the tiling and the page: the
 * circuits offered first, in order, then every other length as it is first
 * met, each the next of the Explorer's distinct hues.
 */
export function circuitPalette(offered: readonly number[]): (length: number) => Rgb {
  const rank = new Map<number, number>();
  for (const l of offered) if (!rank.has(l)) rank.set(l, rank.size);
  return (length) => {
    let r = rank.get(length);
    if (r === undefined) { r = rank.size; rank.set(length, r); }
    return circuitHueRgb(r);
  };
}

export interface CircuitPickerProps {
  readonly subset: readonly number[];
  readonly combo: string;
  /** each circuit's colour, by its length in tiles */
  readonly colours: (length: number) => Rgb;
  /** the strand to trace on opening */
  readonly seed: Seed | null;
  readonly onPick: (tile: PickedTile, seed: Seed) => void;
  readonly onClose: () => void;
}

const colorOf = (type: string): Rgb => TILE_PALETTES.bright[type] ?? [200, 200, 200];
const STYLE: MapRenderStyle = {
  leafColors: leafOrder('hex').map(colorOf),
  aggColors: TILE_NAMES.map(colorOf),
  showFills: false,
  showOutlines: true,
  lineColor: LIGHT_LINE_COLOR,
};

export function CircuitPicker({ subset, combo, colours, seed, onPick, onClose }: CircuitPickerProps): JSX.Element {
  const chords = useMemo(() => buildLeafChordTable('hex', subset, comboToMatchingIndices('hex', subset, combo)), [subset, combo]);
  const apiRef = useRef<InfiniteCanvasApi | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const camera = useRef(createCamera(0, 0, 36)).current;
  const first = useRef(seed).current;
  const [follow, setFollow] = useState(true);
  const [note, setNote] = useState<string | null>(null);

  const onTraceSeed = useCallback((s: Seed | null) => {
    if (!s) return;
    const at = locateTraceStart(INFINITE_SEED, undefined, s);
    if (!at) { setNote('That tap is not on a tile of the world.'); return; }
    setNote(null);
    onPick({ path: at.tile === '' ? [] : at.tile.split('.').map(Number), edge: at.edge }, s);
  }, [onPick]);

  useEffect(() => boxRef.current?.scrollIntoView({ block: 'nearest' }), []);
  const zoomed = useRef(false);
  const onStatus = useCallback((st: InfiniteCanvasStatus) => {
    // opens on the widest view whose circuits can all be found and coloured
    if (!zoomed.current && st.size.width > 0) zoomed.current = apiRef.current?.zoomToCircuitView() != null;
    // test hooks on the box, written without a render
    const el = boxRef.current;
    if (!el) return;
    if (st.draw) el.dataset.scale = st.draw.scale.toPrecision(4);
    el.dataset.mode = st.mode;
    el.dataset.trace = st.trace.active ? st.trace.status ?? 'walking' : '';
    el.dataset.steps = String(st.trace.steps);
    el.dataset.found = String(st.trace.found);
      }, []);

  const onCamera = useCallback((c: MapCamera) => {
    const el = boxRef.current;
    if (!el) return;
    el.dataset.cx = c.cx.toFixed(2);
    el.dataset.cy = c.cy.toFixed(2);
  }, []);

  return (
    <div className="sh-picker" ref={boxRef} data-testid="sh-picker">
      <InfiniteCanvas
        key={`${subset.join('')}.${combo}`}
        className="map-viewport sh-picker__view"
        ariaLabel="The infinite tiling: tap a strand to pick it, drag to pan, wheel or pinch to zoom"
        seed={INFINITE_SEED}
        family="hex"
        budget={DEFAULT_INSTANCE_BUDGET}
        chords={chords}
        trace
        follow={follow}
        keepCircuits
        keepTails
        findCircuits
        persistFound
        circuitColours={colours}
        traceSeed={first}
        onTraceSeed={onTraceSeed}
        style={STYLE}
        initialCamera={camera}
        apiRef={apiRef}
        onStatusChange={onStatus}
        onCameraChange={onCamera}
      >
        <ViewportTools apiRef={apiRef} followOn={follow} onToggleFollow={() => setFollow((f) => !f)}>
          <button type="button" onClick={onClose} aria-label="Close the tiling" data-testid="sh-picker-close">×</button>
        </ViewportTools>
      </InfiniteCanvas>
      {note && <p className="error" data-testid="sh-picker-note">{note}</p>}
    </div>
  );
}
