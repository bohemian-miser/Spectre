/** What the Ancestry page's address holds: `?rule=023468&combo=140000001&level=5&tiles=57&height=6&depth=2`. */

export interface PageState {
  readonly rule: string;
  readonly combo: string;
  readonly level: number;
  readonly tiles: number;
  /** null for the lowest height the circuit fits in. */
  readonly height: number | null;
  /** Levels of each address counted, from the bottom; held to the height when it is more. */
  readonly depth: number;
}

export const DEFAULT_STATE: PageState = { rule: '023468', combo: '140000001', level: 5, tiles: 57, height: null, depth: 1 };

export function readState(search: string): PageState {
  const q = new URLSearchParams(search);
  const num = (k: string, lo: number, hi: number): number | null => { const v = Number(q.get(k)); return q.has(k) && Number.isInteger(v) && v >= lo && v <= hi ? v : null; };
  const rule = q.get('rule') ?? '', combo = q.get('combo') ?? '';
  const named = /^[0-8]+$/.test(rule) && /^[0-9a-z]{9}$/.test(combo);
  return {
    rule: named ? rule : DEFAULT_STATE.rule,
    combo: named ? combo : DEFAULT_STATE.combo,
    level: num('level', 1, 7) ?? DEFAULT_STATE.level,
    tiles: num('tiles', 1, 1e7) ?? DEFAULT_STATE.tiles,
    height: num('height', 1, 16),
    depth: num('depth', 1, 16) ?? DEFAULT_STATE.depth,
  };
}

export function writeState(s: PageState): string {
  const q = new URLSearchParams({ rule: s.rule, combo: s.combo, level: String(s.level), tiles: String(s.tiles) });
  if (s.height !== null) q.set('height', String(s.height));
  q.set('depth', String(s.depth));
  return q.toString();
}
