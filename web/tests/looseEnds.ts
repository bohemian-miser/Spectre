import type { Page } from '@playwright/test';

/**
 * Ends of drawn segments that no other drawn segment ends at, in canvas
 * pixels, read from the page's hook (`window.__metaExplorer`). `lines`: the
 * strands, turns and circuits of the meshes, as drawn now (those faded
 * below half are left out). `trail`: the followed trail, less its head and
 * its tail. Ends within `rim` pixels of the canvas's edge are left out: a
 * line leaves the picture there.
 */
export const looseEnds = (page: Page, what: 'lines' | 'trail', rim = 40): Promise<{ level: number; ends: number; loose: number[][] }> => page.evaluate(([what, rim]) => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const h = (window as any).__metaExplorer;
  const box = document.querySelector('[data-testid=mx-canvas]')!.getBoundingClientRect();
  const segs: { a: { x: number; y: number }; b: { x: number; y: number }; tau?: [number, number] }[] = [];
  if (what === 'trail') {
    for (const g of h.trailSegments()) {
      const a = h.toCanvas(g.at[0], g.at[1]), b = h.toCanvas(g.at[2], g.at[3]);
      if (a && b) segs.push({ a, b, tau: g.tau });
    }
  } else {
    for (const kind of ['strand', 'turn', 'loop']) {
      let list: any[] = [];
      try { list = h.sample(Infinity, kind); } catch { continue; }
      for (const g of list) {
        if (g.opacity < 0.5) continue;
        const a = h.toCanvas(g.at[0], g.at[1]), b = h.toCanvas(g.at[2], g.at[3]);
        if (a && b) segs.push({ a, b });
      }
    }
  }
  const pts: number[][] = [];
  for (const s of segs) if (Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) >= 1e-3) pts.push([s.a.x, s.a.y], [s.b.x, s.b.y]);
  // the trail's own two ends: the head, and the end of the segment with the lowest trail coordinate
  const own: number[][] = [];
  if (what === 'trail' && segs.length > 0) {
    const head = h.head();
    if (head) own.push([head.x, head.y]);
    let first = segs[0];
    for (const s of segs) if (Math.min(...s.tau!) < Math.min(...first.tau!)) first = s;
    own.push(first.tau![0] <= first.tau![1] ? [first.a.x, first.a.y] : [first.b.x, first.b.y]);
  }
  const cell = (x: number, y: number): string => `${Math.floor(x)},${Math.floor(y)}`;
  const grid = new Map<string, number[]>();
  pts.forEach(([x, y], i) => { const k = cell(x, y); const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); });
  const loose: number[][] = [];
  let ends = 0;
  pts.forEach(([x, y], i) => {
    if (x < rim || y < rim || x > box.width - rim || y > box.height - rim) return;
    ends++;
    if (own.some(([u, v]) => Math.hypot(u - x, v - y) < 1.5)) return;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of grid.get(cell(x + dx, y + dy)) ?? []) if (j !== i && Math.hypot(pts[j][0] - x, pts[j][1] - y) < 0.5) return;
    }
    loose.push([Math.round(x), Math.round(y)]);
  });
  return { level: h.level + h.t, ends, loose };
}, [what, rim] as const);
