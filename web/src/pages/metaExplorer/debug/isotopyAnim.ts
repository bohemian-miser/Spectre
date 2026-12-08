/**
 * Animates candidate morphs of one supertile side by side, all at the same
 * time t, with the exact certificate under each panel. Writes <outBase>.mp4,
 * <outBase>.gif and <outBase>-strip.png (seven times, one row per candidate).
 *
 *   vite-node src/pages/metaExplorer/debug/isotopyAnim.ts -- <outBase> <rule> <combination> <level> <type> <candidate>[,<candidate>…] [frames=96]
 *
 * A candidate is `page`, `weights`, or the name of a file in ../isotopy/candidates/.
 * The child edges inside the supertile follow the outline's own progress g,
 * read from the motion's outline against the cluster's from and to.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HexType } from '../../../core';
import { Borders } from '../borders';
import type { MorphCluster } from '../cluster';
import { hitsAmong, mixed, type Polyline } from '../isotopy/crossings';
import { SAMPLES } from '../isotopy/measure';
import { certify, meshThenWeights, pageMotion, pictureAt, type Motion, type Picture } from '../isotopy/motion';
import { ownCluster } from '../isotopy/own';

const args = process.argv.slice(2).filter((a: string) => a !== '--');
const [outBase, rule, combo, levelArg, type, candArg, framesArg = '96'] = args;
if (!candArg) throw new Error('usage: <outBase> <rule> <combination> <level> <type> <candidate>[,…] [frames]');
const FRAMES = Math.max(2, Number(framesArg)), FPS = 24, HOLD_FIRST = 0.5, HOLD_LAST = 1;
const STRIP_TIMES = [0, 0.25, 0.5, 0.7, 0.8, 0.9, 1];
const RED = '#d11', INK = '#222', GREY = '#999';

interface Entry {
  readonly name: string;
  readonly motion: Motion | null;
  readonly error: string;
  readonly pieces: number;
  readonly certificate: string;
  readonly failed: boolean;
}

const sidesOf = (c: MorphCluster, xy: Float64Array): Float64Array[] =>
  c.sides.map((side) => Float64Array.from(side.flatMap((v) => [xy[2 * v], xy[2 * v + 1]])));

async function load(name: string, c: MorphCluster): Promise<Entry> {
  try {
    let motion: Motion;
    if (name === 'page') motion = pageMotion(c);
    else if (name === 'weights') motion = meshThenWeights(c);
    else {
      const mod = (await import(/* @vite-ignore */ fileURLToPath(new URL(`../isotopy/candidates/${name}.ts`, import.meta.url)))) as { build: (c: MorphCluster) => Motion };
      motion = mod.build(c);
    }
    const v = certify(motion);
    return {
      name, motion, error: '', pieces: v.pieces, failed: v.contact !== null,
      certificate: v.contact ? `touches at t = ${v.contact.t.toFixed(3)}` : 'certified: no touch at any t',
    };
  } catch (e) {
    return { name, motion: null, error: String((e as Error).message ?? e).split('\n')[0], pieces: 0, certificate: '', failed: false };
  }
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

async function main(): Promise<void> {
  const c = ownCluster(new Borders([...rule].map(Number), combo), Number(levelArg), type as HexType, SAMPLES);
  const names = candArg.split(',').filter(Boolean);
  names.sort((a: string, b: string) => (a === 'page' ? -1 : b === 'page' ? 1 : 0));
  const entries: Entry[] = [];
  for (const n of names) entries.push(await load(n, c));

  // One viewport for every panel: the box around everything any candidate ever draws.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = (xy: ArrayLike<number>): void => {
    for (let i = 0; i < xy.length; i += 2) {
      if (xy[i] < minX) minX = xy[i];
      if (xy[i] > maxX) maxX = xy[i];
      if (xy[i + 1] < minY) minY = xy[i + 1];
      if (xy[i + 1] > maxY) maxY = xy[i + 1];
    }
  };
  grow(c.from); grow(c.to);
  for (const e of entries) if (e.motion) for (const g of [e.motion.strands, e.motion.loops, e.motion.outline]) for (const f of g) for (const k of f) grow(k);
  const span = Math.max(maxX - minX, maxY - minY), midX = (minX + maxX) / 2, midY = (minY + maxY) / 2;

  const fromSides = sidesOf(c, c.from), toSides = sidesOf(c, c.to);
  /** The outline's own progress: where its side ends lie between from and to. */
  const progress = (p: Picture): number => {
    let num = 0, den = 0;
    p.outline.forEach((o, J) => {
      const f = fromSides[J], t = toSides[J];
      for (const i of [0, 1, f.length - 2, f.length - 1]) {
        const j = i < 2 ? i : o.length - (f.length - i);
        const d = t[i] - f[i];
        num += (o[j] - f[i]) * d; den += d * d;
      }
    });
    return den > 0 ? Math.max(0, Math.min(1, num / den)) : 1;
  };

  const header = `${rule} · ${combo}, level ${levelArg}, ${type}`;
  const LABEL = 44, HEAD = 30, GAP = 10;

  /** One panel's drawing at time t, in a box of `size` pixels. */
  function panel(e: Entry, t: number, size: number, sw: number, ringR: number, fs: number): string {
    const pad = size * 0.035, k = (size - 2 * pad) / span;
    const X = (x: number): string => (size / 2 + (x - midX) * k).toFixed(2);
    const Y = (y: number): string => (size / 2 - (y - midY) * k).toFixed(2);
    const path = (xy: ArrayLike<number>): string => {
      let d = '';
      for (let i = 0; i < xy.length; i += 2) d += `${i ? 'L' : 'M'}${X(xy[i])} ${Y(xy[i + 1])}`;
      return d;
    };
    let s = `<rect x="0.5" y="0.5" width="${size - 1}" height="${size - 1}" fill="none" stroke="#e4e4e4"/>`;
    if (e.motion) {
      const p = pictureAt(e.motion, t);
      const mesh = mixed(c.from, c.to, progress(p));
      let inner = '';
      for (let i = 0; i < c.inner.length; i += 2) {
        const a = c.inner[i], b = c.inner[i + 1];
        inner += `M${X(mesh[2 * a])} ${Y(mesh[2 * a + 1])}L${X(mesh[2 * b])} ${Y(mesh[2 * b + 1])}`;
      }
      if (p.fade > 0) s += `<path d="${inner}" stroke="${GREY}" stroke-opacity="${(0.6 * p.fade).toFixed(2)}" stroke-width="${sw * 0.6}" fill="none"/>`;
      for (const o of p.outline) s += `<path d="${path(o)}" stroke="${GREY}" stroke-width="${sw}" fill="none"/>`;
      if (p.fade > 0) for (const l of p.loops) s += `<path d="${path(l)}" stroke="${INK}" stroke-opacity="${p.fade.toFixed(2)}" stroke-width="${sw * 0.7}" fill="none"/>`;
      let d = '';
      for (const l of p.strands) d += path(l);
      s += `<path d="${d}" stroke="${INK}" stroke-width="${sw}" stroke-linejoin="round" fill="none"/>`;
      const lines: Polyline[] = [...p.strands.map((xy, id) => ({ xy, id })), ...(p.fade > 0 ? p.loops.map((xy, i) => ({ xy, id: p.strands.length + i })) : [])];
      for (const h of [...hitsAmong(lines), ...hitsAmong(lines, true)]) s += `<circle cx="${X(h.x)}" cy="${Y(h.y)}" r="${ringR}" stroke="${RED}" stroke-width="${sw}" fill="none"/>`;
    } else {
      s += `<text x="${size / 2}" y="${size / 2}" text-anchor="middle" font-size="${fs}" fill="${RED}">${esc(e.error.slice(0, 60))}</text>`;
    }
    return s;
  }

  const labels = (e: Entry, size: number, fs: number): string =>
    `<text x="0" y="${size + fs + 4}" font-size="${fs}" fill="${INK}">${esc(e.name)}${e.motion ? ` · ${e.pieces} straight piece${e.pieces === 1 ? '' : 's'}` : ''}</text>` +
    (e.motion ? `<text x="0" y="${size + 2 * fs + 10}" font-size="${fs}" fill="${e.failed ? RED : '#555'}">${esc(e.certificate)}</text>` : '');

  const PANEL = 420;
  const width = entries.length * PANEL + (entries.length - 1) * GAP + 2 * GAP;
  const height = HEAD + PANEL + LABEL + GAP;
  const frameSvg = (t: number): string => {
    let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="sans-serif"><rect width="100%" height="100%" fill="#fff"/>`;
    s += `<text x="${GAP}" y="20" font-size="14" fill="${INK}">${esc(header)}, t = ${t.toFixed(3)}</text>`;
    entries.forEach((e, i) => {
      s += `<g transform="translate(${GAP + i * (PANEL + GAP)} ${HEAD})">${panel(e, t, PANEL, 1.6, 7, 13)}${labels(e, PANEL, 13)}</g>`;
    });
    return `${s}</svg>`;
  };

  const sh = (cmd: string, a: string[], input?: string): void => {
    const r = spawnSync(cmd, a, { input, encoding: 'utf8', maxBuffer: 1 << 28 });
    if (r.status !== 0) throw new Error(`${cmd} failed: ${(r.stderr || '').slice(-600)}`);
  };

  const dir = join(process.env.ISOTOPY_FRAMES_DIR ?? tmpdir(), `isotopy-anim-${basename(outBase)}`);
  mkdirSync(dir, { recursive: true });
  mkdirSync(dirname(outBase), { recursive: true });
  const evenW = width + (width % 2), evenH = height + (height % 2);
  for (let i = 0; i < FRAMES; i++) {
    const png = join(dir, `f${String(i).padStart(4, '0')}.png`);
    sh('rsvg-convert', ['-w', String(evenW), '-h', String(evenH), '-b', 'white', '-o', png], frameSvg(i / (FRAMES - 1)));
  }

  // Frame list with the holds: first frame 0.5 s, last 1 s, the rest one frame each.
  const list = join(dir, 'list.txt');
  let txt = '';
  for (let i = 0; i < FRAMES; i++) {
    const dur = i === 0 ? HOLD_FIRST : i === FRAMES - 1 ? HOLD_LAST : 1 / FPS;
    txt += `file 'f${String(i).padStart(4, '0')}.png'\nduration ${dur}\n`;
  }
  txt += `file 'f${String(FRAMES - 1).padStart(4, '0')}.png'\n`;
  writeFileSync(list, txt);
  sh('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'fps=24,format=yuv420p', '-c:v', 'libx264', '-crf', '20', '-movflags', '+faststart', `${outBase}.mp4`]);

  const gifW = Math.min(evenW, 840);
  const gif = (fps: number): void =>
    sh('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-filter_complex',
      `fps=${fps},scale=${gifW}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=32[p];[b][p]paletteuse=dither=none`, '-loop', '0', `${outBase}.gif`]);
  gif(24);
  if (statSync(`${outBase}.gif`).size > 7.5e6) gif(12);

  // Contact sheet: one row per candidate, seven times.
  const CELL = 230, SGAP = 8, ROWLAB = 40, SHEAD = 26;
  const sw = SHEAD + entries.length * (CELL + ROWLAB), sWidth = STRIP_TIMES.length * CELL + (STRIP_TIMES.length - 1) * SGAP + 2 * SGAP;
  let strip = `<svg xmlns="http://www.w3.org/2000/svg" width="${sWidth}" height="${sw}" font-family="sans-serif"><rect width="100%" height="100%" fill="#fff"/>`;
  strip += `<text x="${SGAP}" y="18" font-size="13" fill="${INK}">${esc(header)}</text>`;
  entries.forEach((e, r) => {
    STRIP_TIMES.forEach((t, i) => {
      const x = SGAP + i * (CELL + SGAP), y = SHEAD + r * (CELL + ROWLAB);
      strip += `<g transform="translate(${x} ${y})">${panel(e, t, CELL, 1.1, 5, 11)}<text x="2" y="12" font-size="11" fill="${INK}">t = ${t}</text></g>`;
    });
    strip += `<g transform="translate(${SGAP} ${SHEAD + r * (CELL + ROWLAB)})">${labels(e, CELL, 12)}</g>`;
  });
  sh('rsvg-convert', ['-b', 'white', '-o', `${outBase}-strip.png`], `${strip}</svg>`);

  for (const e of entries) console.log(`${e.name}: ${e.motion ? `${e.pieces} pieces, ${e.certificate}` : `error: ${e.error}`}`);
  for (const f of ['mp4', 'gif']) console.log(`${outBase}.${f}: ${(statSync(`${outBase}.${f}`).size / 1e6).toFixed(2)} MB`);
}

await main();
