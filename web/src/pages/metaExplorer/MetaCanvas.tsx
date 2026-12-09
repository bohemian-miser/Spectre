/**
 * The Meta Explorer's canvas as a component: the view (`view/metaView.ts`)
 * and what lies on it, the zoom buttons, the level, Follow and full screen.
 * The Meta Explorer page shows it on its own tiling; the Climb page on the
 * chain of a path (`place`), with the path's line lit (`line`); the
 * Meta (depoke) page with each supertile drawn from the stable metatiles
 * (`depoke`).
 *
 * The page reaches the view through `viewRef` for everything else (Reset,
 * Clear, pace and the drawing options); those calls go after this
 * component's own effects, which make the view.
 */
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { STABLE, type DepokeStep } from './depokeStep';
import type { CachedMetatile } from './view/engine';
import type { Look, Rgb } from './view/glRenderer';
import { MetaView, type Place, type TilingPlace, type ViewState } from './view/metaView';
import type { ChainLine } from './view/protocol';
import '../../styles/meta.css';

/** A CSS colour of the page as 0 to 1 numbers. */
function cssRgb(host: HTMLElement, value: string): Rgb {
  const probe = document.createElement('span');
  probe.style.color = value;
  host.appendChild(probe);
  const m = getComputedStyle(probe).color.match(/[\d.]+/g) ?? ['0', '0', '0'];
  probe.remove();
  return [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255];
}

const lookOf = (host: HTMLElement): Look => ({
  back: cssRgb(host, 'var(--canvas-bg, var(--bg))'),
  edge: cssRgb(host, 'var(--muted)'),
  open: cssRgb(host, 'var(--text)'),
  unknown: cssRgb(host, 'var(--muted)'),
  edgeWidth: 0.6,
  lineWidth: 1,
  openWidth: 1.7,
  edgeStrength: 0.6,
  trailWidth: 2.6,
  trail: cssRgb(host, 'var(--accent)'),
});

/** "level 3 → 4, 40%" */
export const readout = (L: number, t: number): string => `level ${L} → ${L + 1}, ${Math.min(99, Math.floor(t * 100 + 1e-7))}%`;

export interface MetaCanvasProps {
  readonly rule: string;
  readonly combo: string;
  /** The chain to build the tiling out from and where to open; left out, the Meta Explorer's own. */
  readonly place?: TilingPlace | null;
  /** A line of the chain to light, with its lines below. */
  readonly line?: ChainLine | null;
  /** Draw each supertile from the stable metatiles, with the pokes taken out (`depoked.ts`). */
  readonly depoke?: boolean;
  /** With `depoke`: the corner circles taken off as well (`corners.ts`). */
  readonly corners?: boolean;
  /** Plain zoom: the wheel scales the picture and the level is held (`ZoomToggles`). */
  readonly plain?: boolean;
  /** Lines as straight segments (`ZoomToggles`). */
  readonly straight?: boolean;
  /** In the Depoked mode, how far depoking has gone (`DepokeStep`); left out, stable. */
  readonly depokeStep?: DepokeStep;
  readonly follow: boolean;
  readonly onFollow: (on: boolean) => void;
  readonly viewRef?: MutableRefObject<MetaView | null>;
  /** The view's state, each time something other than the level has changed. */
  readonly onState?: (s: ViewState) => void;
  readonly onCache?: (items: readonly CachedMetatile[]) => void;
  readonly onPlace?: (p: Place | null) => void;
  readonly className?: string;
}

const keyOf = (x: unknown): string => (x ? JSON.stringify(x) : '');

export function MetaCanvas({ rule, combo, place = null, line = null, depoke = false, corners = false, depokeStep = STABLE, plain = false, straight = false, follow, onFollow, viewRef, onState, onCache, onPlace, className }: MetaCanvasProps): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const readoutRef = useRef<HTMLSpanElement>(null);
  const own = useRef<MetaView | null>(null);
  const [state, setState] = useState<ViewState | null>(null);
  /** The tiling and the lit line the view was last given. */
  const shown = useRef({ tiling: '', line: '' });
  const listeners = useRef({ onState, onCache, onPlace });
  listeners.current = { onState, onCache, onPlace };

  // full screen: the canvas and what lies on it
  const [full, setFull] = useState(false);
  const [fullFailed, setFullFailed] = useState(false);
  useEffect(() => {
    const changed = (): void => setFull(document.fullscreenElement === hostRef.current && hostRef.current !== null);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const toggleFull = (): void => {
    const host = hostRef.current;
    if (!host) return;
    setFullFailed(false);
    try {
      const done = document.fullscreenElement ? document.exitFullscreen() : host.requestFullscreen ? host.requestFullscreen() : Promise.reject(new Error('no full screen'));
      done.catch(() => setFullFailed(true));
    } catch { setFullFailed(true); }
  };

  useEffect(() => {
    const host = hostRef.current, canvas = canvasRef.current;
    if (!host || !canvas) return;
    let last: ViewState | null = null;
    const view = new MetaView(host, canvas, lookOf(host), (s) => {
      if (readoutRef.current) {
        readoutRef.current.textContent = readout(s.L, s.t);
        readoutRef.current.dataset.level = String(s.level);
      }
      // the level changes every frame of a zoom; the rest of the page hears only of the other changes
      if (!last || last.webgl !== s.webgl || last.busy !== s.busy || last.building !== s.building || last.plain !== s.plain || last.drawing !== s.drawing || last.many !== s.many || last.openAt !== s.openAt || last.unknown !== s.unknown || last.working !== s.working || last.open !== s.open || last.closed !== s.closed || last.error !== s.error || (last.trail === null) !== (s.trail === null) || last.trail?.circuit !== s.trail?.circuit) {
        setState(s);
        listeners.current.onState?.(s);
      }
      last = s;
    }, (items) => listeners.current.onCache?.(items));
    own.current = view;
    shown.current = { tiling: '', line: '' };
    if (viewRef) viewRef.current = view;
    view.setPlaceListener((p) => listeners.current.onPlace?.(p));
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const relook = (): void => view.setLook(lookOf(host));
    scheme.addEventListener('change', relook);
    return () => {
      scheme.removeEventListener('change', relook);
      view.dispose();
      own.current = null;
      if (viewRef) viewRef.current = null;
    };
  }, []);

  // a new combination or chain makes a new tiling, with the line lit on it; a new line alone is lit on the tiling there is
  const placeKey = keyOf(place), lineKey = keyOf(line);
  useEffect(() => {
    const view = own.current;
    if (!view) return;
    const tiling = `${rule}|${combo}|${placeKey}`;
    if (shown.current.tiling !== tiling) {
      // the mode first, so that a Depoked view never builds the full metatiles for its first picture
      view.setDepoke(depoke, depokeStep, corners);
      view.setStraight(straight);
      view.setCombination([...rule].map(Number), combo, place, line);
      shown.current = { tiling, line: lineKey };
    } else if (shown.current.line !== lineKey) {
      view.light(line);
      shown.current.line = lineKey;
    }
  }, [rule, combo, placeKey, lineKey]);

  useEffect(() => { own.current?.setFollow(follow); }, [follow]);
  useEffect(() => { own.current?.setDepoke(depoke, depokeStep, corners); }, [depoke, corners, depokeStep.iteration, depokeStep.top, depokeStep.levels?.join()]);
  useEffect(() => { own.current?.setPlain(plain); }, [plain]);
  useEffect(() => { own.current?.setStraight(straight); }, [straight]);

  return (
    <div className={`mx-host${className ? ` ${className}` : ''}`} ref={hostRef} data-testid="mx-host" data-busy={state?.busy ?? true} data-rule={rule} data-combo={combo} data-depoke={depoke ? 'yes' : 'no'} data-corners={depoke && corners ? 'yes' : 'no'}>
      <canvas ref={canvasRef} className="mx-canvas" data-testid="mx-canvas" aria-label="The tiling: drag to pan, wheel or pinch to zoom" />
      {/* on the canvas: the zoom buttons, the level, and following a line */}
      <div className="mx-tools" data-testid="mx-tools">
        <button type="button" data-testid="mx-in" title="Zoom in" aria-label="Zoom in" onClick={() => own.current?.zoomBy(-0.5)}>+</button>
        <button type="button" data-testid="mx-out" title="Zoom out" aria-label="Zoom out" onClick={() => own.current?.zoomBy(0.5)}>−</button>
        <span className="mx-readout" data-testid="mx-readout" ref={readoutRef}>{readout(0, 0)}</span>
        <label className="mx-check">
          <input type="checkbox" data-testid="mx-follow" checked={follow} onChange={(e) => onFollow(e.target.checked)} />
          Follow
        </label>
        <button type="button" className="mx-full" data-testid="mx-full" aria-pressed={full} title={full ? 'Leave full screen' : 'Full screen'} aria-label={full ? 'Leave full screen' : 'Full screen'} onClick={toggleFull}>{full ? '⤡' : '⤢'}</button>
        {full ? <span className="mx-note" data-testid="mx-full-hint">Esc to leave</span> : null}
        {fullFailed ? <span className="mx-note is-warn" data-testid="mx-full-failed">Full screen is not available here.</span> : null}
      </div>
    </div>
  );
}

/** Simplify or Plain zoom, Curved or Straight lines: for the page's controls, with `MetaCanvas`'s `plain` and `straight`. */
export function ZoomToggles({ plain, straight, onPlain, onStraight }: { plain: boolean; straight: boolean; onPlain: (on: boolean) => void; onStraight: (on: boolean) => void }): JSX.Element {
  return (
    <>
      <span className="mx-pair" role="group" aria-label="Zoom">
        <button type="button" data-testid="mx-zoom-simplify" aria-pressed={!plain} title="Zooming out turns each cluster of hexagons into one hexagon" onClick={() => onPlain(false)}>Simplify</button>
        <button type="button" data-testid="mx-zoom-plain" aria-pressed={plain} title="Zooming only makes this picture larger or smaller" onClick={() => onPlain(true)}>Plain zoom</button>
      </span>
      <span className="mx-pair" role="group" aria-label="Lines">
        <button type="button" data-testid="mx-lines-curved" aria-pressed={!straight} onClick={() => onStraight(false)}>Curved</button>
        <button type="button" data-testid="mx-lines-straight" aria-pressed={straight} onClick={() => onStraight(true)}>Straight</button>
      </span>
    </>
  );
}
