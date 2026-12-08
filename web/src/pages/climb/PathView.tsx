/**
 * One supertile of a path, drawn by the Meta Explorer's renderer
 * (`metaExplorer/view/glRenderer.ts`): its children as hexagons with their
 * lines at t = 0, its own hexagon and lines at t = 1. The line the path
 * runs along is in the accent colour, and the child line it comes up
 * through is drawn over it as the renderer's trail. Drag to pan, wheel or
 * pinch to zoom.
 */
import { useEffect, useRef, useState } from 'react';
import { VERTEX_FLOATS, type Instance } from '../metaExplorer/view/engine';
import { createMetaRenderer, type Look, type MetaRenderer, type Rgb } from '../metaExplorer/view/glRenderer';
import type { Supertile } from './model';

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
  trailWidth: 3,
  trail: cssRgb(host, 'var(--text)'),
});

/** Per line of the mesh, its colour: the path's line in the accent, the rest muted. */
function coloursOf(s: Supertile, accent: Rgb, muted: Rgb): Uint8Array {
  const n = s.mesh.strandCount + s.mesh.loopCount;
  const out = new Uint8Array(4 * n);
  const lit = s.strand >= 0 ? s.strand : s.loop >= 0 ? s.mesh.strandCount + s.loop : -1;
  for (let i = 0; i < n; i++) {
    const c = i === lit ? accent : muted;
    out.set([Math.round(c[0] * 255), Math.round(c[1] * 255), Math.round(c[2] * 255), 255], 4 * i);
  }
  return out;
}

/** The segments of the child line the path comes up through, placed: their t = 1 ends mapped into the children's frame. */
function pieceVerts(s: Supertile): Float32Array | null {
  if (s.piece < 0) return null;
  const line = s.strand >= 0 ? s.strand : s.mesh.strandCount + s.loop;
  const range = s.strand >= 0 ? s.mesh.strands : s.mesh.loops;
  const [re, im, tx, ty] = s.to;
  const out: number[] = [];
  for (let n = range.start; n < range.start + range.count; n++) {
    const o = n * 4 * VERTEX_FLOATS;
    if (s.mesh.verts[o + 10] !== line || s.mesh.piece[n] !== s.piece) continue;
    for (let k = 0; k < 4; k++) {
      const v = Array.from(s.mesh.verts.subarray(o + k * VERTEX_FLOATS, o + (k + 1) * VERTEX_FLOATS));
      for (const at of [4, 6]) {
        const x = v[at], y = v[at + 1];
        v[at] = re * x - im * y + tx;
        v[at + 1] = im * x + re * y + ty;
      }
      v[10] = 0;
      out.push(...v);
    }
  }
  return new Float32Array(out);
}

interface Cam { x: number; y: number; scale: number }

export function PathView({ supertile, t }: { supertile: Supertile; t: number }): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<MetaRenderer | null>(null);
  const [noGl, setNoGl] = useState(false);
  const cam = useRef<Cam>({ x: 0, y: 0, scale: 40 });
  const frame = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;
  const lookRef = useRef<Look | null>(null);

  const draw = (): void => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const host = hostRef.current, gl = glRef.current;
      if (!host || !gl || !lookRef.current) return;
      const c = cam.current;
      gl.draw({ level: 0, t: tRef.current, x: c.x, y: c.y, turn: 0, scale: c.scale, width: host.clientWidth, height: host.clientHeight, dpr: window.devicePixelRatio || 1, edges: true, look: lookRef.current, trail: { tau: [0, 1], closed: true } });
    });
  };

  const fit = (s: Supertile): void => {
    const host = hostRef.current;
    if (!host) return;
    // the children lie within about four child sides of the hexagon's centre
    cam.current = { x: s.to[2], y: s.to[3], scale: Math.min(host.clientWidth, host.clientHeight) / 9 };
  };

  useEffect(() => {
    const canvas = canvasRef.current, host = hostRef.current;
    if (!canvas || !host) return;
    const gl = createMetaRenderer(canvas);
    if (!gl) { setNoGl(true); return; }
    glRef.current = gl;
    lookRef.current = lookOf(host);
    const resize = new ResizeObserver(() => draw());
    resize.observe(host);
    return () => { resize.disconnect(); cancelAnimationFrame(frame.current); gl.dispose(); glRef.current = null; };
  }, []);

  useEffect(() => {
    const gl = glRef.current, host = hostRef.current;
    if (!gl || !host) return;
    const look = lookOf(host);
    lookRef.current = look;
    gl.clear();
    gl.setMesh(0, supertile.mesh);
    const inst: Instance = { key: 'supertile', mesh: supertile.mesh.key, from: [1, 0, 0, 0], to: supertile.to, colours: coloursOf(supertile, cssRgb(host, 'var(--accent)'), look.edge), open: 0, unknown: 0 };
    gl.setInstances(0, null, [inst]);
    gl.setTrail(0, pieceVerts(supertile));
    fit(supertile);
    draw();
  }, [supertile]);

  useEffect(() => { draw(); }, [t]);

  // drag to pan, wheel and pinch to zoom
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pointers = new Map<number, { x: number; y: number }>();
    const zoomAt = (px: number, py: number, f: number): void => {
      const box = canvas.getBoundingClientRect(), c = cam.current;
      const wx = c.x + (px - box.left - box.width / 2) / c.scale, wy = c.y - (py - box.top - box.height / 2) / c.scale;
      const scale = c.scale * f;
      cam.current = { scale, x: wx - (px - box.left - box.width / 2) / scale, y: wy + (py - box.top - box.height / 2) / scale };
      draw();
    };
    const wheel = (e: WheelEvent): void => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); };
    const downH = (e: PointerEvent): void => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); };
    const move = (e: PointerEvent): void => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      if (pointers.size === 1) {
        const c = cam.current;
        cam.current = { ...c, x: c.x - (e.clientX - p.x) / c.scale, y: c.y + (e.clientY - p.y) / c.scale };
        draw();
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.entries()];
        const other = a[0] === e.pointerId ? b[1] : a[1];
        const before = Math.hypot(p.x - other.x, p.y - other.y), after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        if (before > 0) zoomAt((e.clientX + other.x) / 2, (e.clientY + other.y) / 2, after / before);
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const up = (e: PointerEvent): void => { pointers.delete(e.pointerId); };
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('pointerdown', downH);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    return () => {
      canvas.removeEventListener('wheel', wheel);
      canvas.removeEventListener('pointerdown', downH);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
    };
  }, []);

  const zoom = (f: number): void => { cam.current = { ...cam.current, scale: cam.current.scale * f }; draw(); };

  return (
    <div className="cl-view" ref={hostRef} data-testid="cl-view" data-level={supertile.level + 1} data-type={supertile.type} data-strand={supertile.strand} data-loop={supertile.loop} data-piece={supertile.piece}>
      <canvas ref={canvasRef} className="cl-canvas" data-testid="cl-canvas" aria-label="The supertile: drag to pan, wheel or pinch to zoom" />
      <div className="cl-view__tools">
        <button type="button" data-testid="cl-in" aria-label="Zoom in" onClick={() => zoom(1.25)}>+</button>
        <button type="button" data-testid="cl-out" aria-label="Zoom out" onClick={() => zoom(0.8)}>−</button>
        <button type="button" data-testid="cl-fit" onClick={() => { fit(supertile); draw(); }}>Fit</button>
      </div>
      {noGl ? <p className="cl-note is-warn" data-testid="cl-nowebgl">This view needs WebGL2.</p> : null}
    </div>
  );
}
