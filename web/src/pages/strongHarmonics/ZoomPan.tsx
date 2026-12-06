/**
 * A box whose content zooms and pans: the mouse wheel zooms about the
 * pointer, dragging pans, and the buttons zoom about the middle or go back
 * to the whole picture. A drag doesn't count as a click on what's under it.
 * The content sees `--zp-thin`, one over the square root of the zoom, to
 * keep lines from growing as fast as the picture.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';

interface View { readonly z: number; readonly x: number; readonly y: number }
const WHOLE: View = { z: 1, x: 0, y: 0 };
const MAX_ZOOM = 60;

/** The view zoomed by f about (px, py), in the box's pixels. */
export function zoomAbout(v: View, f: number, px: number, py: number): View {
  const z = Math.min(MAX_ZOOM, Math.max(1, v.z * f));
  const k = z / v.z;
  return z === 1 ? WHOLE : { z, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
}

export function ZoomPan({ children, testid, reset, className = '' }: { children: ReactNode; testid?: string; reset?: unknown; className?: string }): JSX.Element {
  const [v, setV] = useState<View>(WHOLE);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; v: View; moved: boolean } | null>(null);
  const dragged = useRef(false);
  useEffect(() => setV(WHOLE), [reset]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const f = Math.exp(-Math.max(-300, Math.min(300, e.deltaY)) * 0.002);
      setV((w) => zoomAbout(w, f, e.clientX - r.left, e.clientY - r.top));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  const middle = (f: number) => {
    const r = box.current?.getBoundingClientRect();
    setV((w) => zoomAbout(w, f, (r?.width ?? 0) / 2, (r?.height ?? 0) / 2));
  };
  return (
    <div className={`zp ${className}`}>
      <div
        ref={box}
        className={`zp__box${drag.current?.moved ? ' is-dragging' : ''}`}
        data-testid={testid}
        data-zoom={v.z.toFixed(3)}
        data-x={v.x.toFixed(1)}
        data-y={v.y.toFixed(1)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, v, moved: false };
          dragged.current = false;
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          if (!d.moved && Math.hypot(dx, dy) < 4) return;
          if (!d.moved) { d.moved = true; box.current?.setPointerCapture(e.pointerId); }
          setV({ ...d.v, x: d.v.x + dx, y: d.v.y + dy });
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          if (d?.moved) { dragged.current = true; box.current?.releasePointerCapture(e.pointerId); }
          drag.current = null;
        }}
        onPointerCancel={() => { drag.current = null; }}
        onClickCapture={(e) => { if (dragged.current) { e.stopPropagation(); dragged.current = false; } }}
      >
        <div className="zp__content" style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.z})`, ['--zp-thin' as string]: 1 / Math.sqrt(v.z) }}>{children}</div>
      </div>
      <div className="zp__tools">
        <button type="button" onClick={() => middle(1.5)} aria-label="Zoom in" data-testid={testid && `${testid}-in`}>+</button>
        <button type="button" onClick={() => middle(1 / 1.5)} aria-label="Zoom out" data-testid={testid && `${testid}-out`}>−</button>
        <button type="button" onClick={() => setV(WHOLE)} aria-label="Whole picture" data-testid={testid && `${testid}-fit`} disabled={v === WHOLE}>⤢</button>
      </div>
    </div>
  );
}
