/**
 * A film (`film.ts`) played on a loop. The clock is the time since `t0`, so
 * two films given one `t0` stay in step; frames are drawn only while the
 * film is on screen. `speed` (the page's `?speed=`) runs every clock faster,
 * for tests.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { filmMs, itemOpacity, itemPath, type Film } from './film';

export const SPEED = ((): number => {
  const v = Number(new URLSearchParams(window.location.search).get('speed'));
  return Number.isFinite(v) && v > 0 ? v : 1;
})();

/** Where a film is at a time: shot, time within it (0 to 1), and whole loops gone by. */
export function frameAt(film: Film, ms: number): { shot: number; s: number; loops: number } {
  const total = filmMs(film), loops = Math.floor(ms / total);
  let t = ms - loops * total;
  for (let k = 0; k < film.shots.length; k++) {
    const d = film.shots[k].ms;
    if (t < d) return { shot: k, s: t / d, loops };
    t -= d;
  }
  return { shot: film.shots.length - 1, s: 1, loops };
}

export function FilmView({ film, name, t0, label }: { film: Film; name: string; t0: number; label: string }): JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => performance.now());
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = host.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setShown(true); return; }
    const io = new IntersectionObserver((es) => setShown(es.some((e) => e.isIntersecting)));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!shown) return;
    let frame = 0;
    const tick = (t: number): void => { setNow(t); frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [shown]);
  const f = frameAt(film, Math.max(0, now - t0) * SPEED);
  const shot = film.shots[f.shot];
  const [x, y, w, h] = shot.box;
  const paths = useMemo(() => shot.items.map((it) => ({ it, d: itemPath(it, f.s), o: itemOpacity(it, f.s) })), [shot, f.s]);
  return (
    <div className="pf-film" ref={host} data-testid="pf-film" data-name={name} data-shot={f.shot} data-shots={film.shots.length} data-loops={f.loops} data-ms={filmMs(film)} data-stage={shot.stage}>
      <svg className="pf-svg" viewBox={`${x.toFixed(4)} ${(-y - h).toFixed(4)} ${w.toFixed(4)} ${h.toFixed(4)}`} role="img" aria-label={label} style={film.wide ? { aspectRatio: `${w} / ${h}` } : undefined}>
        {paths.map(({ it, d, o }, k) => <path key={k} d={d} className={`pf-ink pf-ink--${it.ink}`} opacity={o < 1 ? o.toFixed(3) : undefined} style={it.fill ? { fill: it.fill } : undefined} data-fill={it.fill ? '' : undefined} />)}
      </svg>
      <p className="pf-note" data-testid="pf-note">{shot.note ?? ' '}</p>
    </div>
  );
}
