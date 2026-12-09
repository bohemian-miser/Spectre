import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FIND_CEILING,
  DEFAULT_PYRAMID_AT,
  DEFAULT_TRAIL_WIDTH,
  MIN_FIND_CEILING,
  CODEC_VERSION,
  DEFAULT_EXPLORER_STATE,
  DEFAULT_FLAGS,
  DEFAULT_LINK_STATE,
  LINK_FLAGS,
  FLAG,
  MAX_LEVEL,
  decodeExplorerQuery,
  decodeExplorerState,
  encodeExplorerQuery,
  encodeExplorerState,
  normalizeExplorerState,
  supportsInfiniteMode,
  EXPLORER_MODES,
  DEFAULT_LINE_SCALE,
  MIN_LINE_SCALE,
  clampLineScale,
  type ExplorerState,
} from '../serialize';
import { UNROOTED_MAX_LEVEL } from '../unrooted';
import {
  DEFAULT_INSTANCE_BUDGET,
  INSTANCE_BUDGETS,
  MAX_INSTANCE_BUDGET,
  MIN_INSTANCE_BUDGET,
  clampInstanceBudget,
} from '../unrooted';
import { FAMILIES, leafOrder } from '../families';
import { enumerateMatchings, nonCrossingForTile } from '../matchings';
import { connectionCount } from '../edges';
import { explorerFindCircuits, explorerPersistFound } from '../../lib/explorerReducer';
import { subsetToEdges, validEdgeSubsets } from '../subsets';

const q = (s: string): URLSearchParams => new URLSearchParams(s);

describe('explorer state codec', () => {
  it('emits only the version for the default state', () => {
    expect(encodeExplorerQuery(DEFAULT_EXPLORER_STATE)).toBe(`v=${CODEC_VERSION}`);
    expect(decodeExplorerQuery('')).toEqual(DEFAULT_EXPLORER_STATE);
    expect(DEFAULT_FLAGS).toBe(135);
    expect(DEFAULT_FLAGS & FLAG.NON_CROSSING_ONLY).toBe(FLAG.NON_CROSSING_ONLY);
    expect(DEFAULT_FLAGS & FLAG.RAINBOW_TAILS).toBe(0);
    expect(DEFAULT_FLAGS & FLAG.BACKGROUNDS).toBe(FLAG.BACKGROUNDS);
  });

  it('links from other pages drop the backgrounds and nothing else', () => {
    expect(LINK_FLAGS).toBe(134);
    expect(LINK_FLAGS & FLAG.BACKGROUNDS).toBe(0);
    expect(LINK_FLAGS | FLAG.BACKGROUNDS).toBe(DEFAULT_FLAGS);
    expect(DEFAULT_LINK_STATE).toEqual({ ...DEFAULT_EXPLORER_STATE, flags: LINK_FLAGS });
    const q = encodeExplorerQuery(DEFAULT_LINK_STATE);
    expect(q).toContain('fl=134');
    expect(q).not.toContain('tk=');
    expect(decodeExplorerQuery(q)).toEqual(DEFAULT_LINK_STATE);
  });

  it('round-trips a fully populated state', () => {
    const state: ExplorerState = {
      family: 'spectre',
      rootTile: 'Theta',
      level: 3,
      subset: [2, 5, 7, 8],
      matching: [0, 2, 0, 2, 0, 0, 2, 0, 0, 0],
      flags: 0b1101111,
      colorScheme: 'custom',
      customColors: { Delta: 'dcdcdc', Xi: 'fff200' },
      contracts: { 2: { minor: 2, t: 0.6 }, 5: { minor: 1, t: 0.4 } },
      overlays: { Delta: [[0, 4], [2, 5]], Xi: [[1, 3]] },
      camera: { x: 12.5, y: -3.2, scale: 1.8 },
    };
    const decoded = decodeExplorerState(encodeExplorerState(state));
    expect(decoded).toEqual(state);
    expect(normalizeExplorerState(decoded)).toEqual(decoded);
  });

  it('prefers the canonical combination string and falls back to m=', () => {
    const base: ExplorerState = {
      ...DEFAULT_EXPLORER_STATE,
      subset: [2, 5, 7, 8],
      matching: [0, 2, 0, 2, 0, 0, 2, 0, 0, 0],
    };
    const params = encodeExplorerState(base);
    expect(params.get('e')).toBe('2578');
    expect(params.get('c')).toBe('0101001000');
    expect(params.get('m')).toBeNull();
    expect(decodeExplorerState(params).matching).toEqual(base.matching);

    // matching index 1 for Theta is a CROSSING matching -> not combo-representable
    const exotic: ExplorerState = { ...base, matching: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0] };
    const exoticParams = encodeExplorerState(exotic);
    expect(exoticParams.get('c')).toBeNull();
    expect(exoticParams.get('m')).toBe('0.1');
    expect(decodeExplorerState(exoticParams).matching).toEqual(exotic.matching);
  });

  it('c wins when both c and m are present', () => {
    const decoded = decodeExplorerState(q('e=2578&c=0100000000&m=0.1'));
    const theta = decoded.matching[1];
    expect(theta).toBe(nonCrossingForTile('spectre', 'Theta', new Set([2, 5, 7, 8]))[1]);
  });

  it('is lenient about junk', () => {
    const decoded = decodeExplorerState(
      q('f=klein&t=Bottle&lv=99&e=xy&fl=abc&cs=neon&cam=1,2&ct=oops&ov=&unknown=1'),
    );
    expect(decoded.family).toBe('spectre');
    expect(decoded.rootTile).toBe('Delta');
    expect(decoded.level).toBe(MAX_LEVEL); // clamped, not crashed
    // the infinite view takes any level its ancestor chain can reach: a circuit's link names its birth level
    expect(decodeExplorerState(q('lv=12&md=infinite')).level).toBe(12);
    expect(decodeExplorerState(q('lv=99&md=infinite')).level).toBe(UNROOTED_MAX_LEVEL);
    expect(decodeExplorerState(q('lv=12')).level).toBe(MAX_LEVEL);
    expect(decoded.subset).toEqual([]);
    expect(decoded.flags).toBe(DEFAULT_FLAGS);
    expect(decoded.colorScheme).toBe('bright');
    expect(decoded.camera).toBeUndefined();
    expect(decoded.contracts).toBeUndefined();
    expect(decoded.overlays).toEqual({});
  });

  it('clamps out-of-range matching indices instead of failing', () => {
    // Delta has a single matching under {2,5,7,8}
    const decoded = decodeExplorerState(q('e=2578&m=17'));
    expect(decoded.matching[0]).toBe(0);
    const big = decodeExplorerState(q('e=2578&c=z000000000'));
    expect(big.matching[0]).toBe(0);
  });

  it('drops asymmetric class-0 contract overrides', () => {
    const bad = decodeExplorerState(q('e=0356&ct=0:0@0.25'));
    // clamped back to the seam centre, i.e. the default
    expect(bad.contracts?.[0]).toEqual({ minor: 0, t: 1 });
    const good = decodeExplorerState(q('e=2578&ct=2:2@0.60'));
    expect(good.contracts?.[2]).toEqual({ minor: 2, t: 0.6 });
  });

  it('handles the hexagon family’s shorter matching vector', () => {
    const state: ExplorerState = {
      ...DEFAULT_EXPLORER_STATE,
      family: 'hex',
      subset: [1, 5],
      matching: leafOrder('hex').map(() => 0),
    };
    const decoded = decodeExplorerState(encodeExplorerState(state));
    expect(decoded.matching.length).toBe(9);
    expect(decoded).toEqual(state);
  });

  it('round-trips randomized states (property test)', () => {
    let seed = 12345;
    const rnd = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const families = ['spectre', 'hex', 'hat', 'turtle'] as const;
    for (let iter = 0; iter < 200; iter++) {
      const family = families[Math.floor(rnd() * families.length)];
      const valid = validEdgeSubsets(family);
      const subset = subsetToEdges(valid[Math.floor(rnd() * valid.length)].mask);
      const matching = leafOrder(family).map((type) => {
        const n = connectionCount(family, type, new Set(subset));
        const all = enumerateMatchings(n).length;
        return all ? Math.floor(rnd() * all) : 0;
      });
      const state: ExplorerState = {
        family,
        rootTile: 'Delta',
        level: Math.floor(rnd() * 7),
        subset,
        matching,
        flags: Math.floor(rnd() * 256),
        colorScheme: 'bright',
        overlays: rnd() > 0.5 ? { Delta: [[0, 1]] } : {},
        ...(rnd() > 0.7 ? { camera: { x: 1.25, y: -2.5, scale: 3 } } : {}),
      };
      const params = encodeExplorerState(state);
      expect(decodeExplorerState(params), params.toString()).toEqual(state);
    }
  });
});

/**
 * Renderer mode (`md=`) — ADDITIVE: the default state still encodes to exactly
 * `v=1`, every pre-existing link decodes unchanged, and `infinite` only
 * survives for families the un-rooted engine can actually generate.
 */
describe('explorer mode in the URL', () => {
  it('is absent from the default state and from rooted states', () => {
    expect(DEFAULT_EXPLORER_STATE.mode).toBeUndefined();
    expect(encodeExplorerQuery(DEFAULT_EXPLORER_STATE)).toBe(`v=${CODEC_VERSION}`);
    expect(encodeExplorerQuery({ ...DEFAULT_EXPLORER_STATE, mode: 'rooted' })).toBe(
      `v=${CODEC_VERSION}`,
    );
    expect(decodeExplorerQuery('v=1').mode).toBeUndefined();
  });

  it('round-trips infinite mode', () => {
    const state: ExplorerState = {
      ...DEFAULT_EXPLORER_STATE,
      level: 8,
      subset: [2, 5, 7, 8],
      mode: 'infinite',
    };
    const query = encodeExplorerQuery(state);
    expect(query).toContain('md=infinite');
    const back = decodeExplorerQuery(query);
    expect(back.mode).toBe('infinite');
    expect(back.level).toBe(8);
    expect(normalizeExplorerState(state)).toEqual(back);
    // Canonical: encode ∘ decode ∘ encode is a fixed point.
    expect(encodeExplorerQuery(back)).toBe(query);
  });

  it('offers infinite mode for every family the engine now generates', () => {
    for (const f of FAMILIES) {
      expect(supportsInfiniteMode(f)).toBe(true);
      const encoded = encodeExplorerQuery({
        ...DEFAULT_EXPLORER_STATE,
        family: f,
        mode: 'infinite',
        // Hex has 9 leaves: the matching vector must match the family or the
        // codec would refuse the state for an unrelated reason.
        matching: new Array(leafOrder(f).length).fill(0),
      });
      expect(encoded).toContain('md=infinite');
      expect(decodeExplorerQuery(`v=1&f=${f}&md=infinite`).mode).toBe('infinite');
    }
    expect(EXPLORER_MODES).toEqual(['rooted', 'infinite']);
  });

  it('falls back to rooted for junk modes', () => {
    expect(decodeExplorerQuery('v=1&md=teleport').mode).toBeUndefined();
    expect(decodeExplorerQuery('v=1&md=').mode).toBeUndefined();
  });
});

/**
 * Instance budget (`bg=`) — additive in the same way, and only meaningful
 * alongside `md=infinite`.
 */
describe('instance budget in the URL', () => {
  const infinite: ExplorerState = { ...DEFAULT_EXPLORER_STATE, mode: 'infinite' };

  it('is omitted at the default and on rooted links', () => {
    expect(encodeExplorerQuery({ ...infinite, budget: DEFAULT_INSTANCE_BUDGET })).toBe(
      `v=${CODEC_VERSION}&md=infinite`,
    );
    // A budget with no infinite mode to spend it on never reaches the URL.
    expect(
      encodeExplorerQuery({ ...DEFAULT_EXPLORER_STATE, budget: MAX_INSTANCE_BUDGET }),
    ).toBe(`v=${CODEC_VERSION}`);
    expect(decodeExplorerQuery('v=1&bg=5000000').budget).toBeUndefined();
  });

  it('round-trips every offered preset', () => {
    for (const b of INSTANCE_BUDGETS) {
      const query = encodeExplorerQuery({ ...infinite, budget: b });
      const back = decodeExplorerQuery(query);
      expect(back.budget ?? DEFAULT_INSTANCE_BUDGET).toBe(b);
      expect(encodeExplorerQuery(back)).toBe(query); // canonical
    }
  });

  it('clamps out-of-range and junk values', () => {
    expect(decodeExplorerQuery('v=1&md=infinite&bg=999999999').budget).toBe(MAX_INSTANCE_BUDGET);
    expect(decodeExplorerQuery('v=1&md=infinite&bg=1').budget).toBe(MIN_INSTANCE_BUDGET);
    expect(decodeExplorerQuery('v=1&md=infinite&bg=banana').budget).toBeUndefined();
    expect(clampInstanceBudget(Number.NaN)).toBe(DEFAULT_INSTANCE_BUDGET);
  });

  it('leaves pre-budget links byte-identical', () => {
    // Canonical order: `md=` is written last, after the shared params.
    for (const link of ['v=1', 'v=1&lv=4&e=2578&c=0100101100', 'v=1&lv=7&md=infinite']) {
      expect(encodeExplorerQuery(decodeExplorerQuery(link))).toBe(link);
    }
  });
});

/**
 * Strand-line thickness (`lw=`). Unlike `bg=` it is NOT tied to a mode — the
 * rooted view strokes in world units and the map's views in CSS px, but the
 * multiplier means the same thing to both.
 */
describe('line thickness in the URL', () => {
  it('is omitted at the default', () => {
    expect(DEFAULT_EXPLORER_STATE.lineWidth).toBeUndefined();
    expect(encodeExplorerQuery({ ...DEFAULT_EXPLORER_STATE, lineWidth: DEFAULT_LINE_SCALE })).toBe(
      `v=${CODEC_VERSION}`,
    );
    expect(decodeExplorerQuery('v=1').lineWidth).toBeUndefined();
  });

  it('round-trips canonically in either mode', () => {
    for (const base of [
      DEFAULT_EXPLORER_STATE,
      { ...DEFAULT_EXPLORER_STATE, mode: 'infinite' as const },
    ]) {
      for (const lw of [0.25, 0.5, 1.5, 2, 3.75, 6, 40]) {
        const query = encodeExplorerQuery({ ...base, lineWidth: lw });
        expect(query).toContain(`lw=${lw}`);
        const back = decodeExplorerQuery(query);
        expect(back.lineWidth).toBe(lw);
        expect(encodeExplorerQuery(back)).toBe(query); // canonical
      }
    }
  });

  it('has no ceiling — the number box takes any weight', () => {
    // The whole point of a number box rather than a slider.
    for (const lw of [8, 25, 400, 12_345.5]) {
      expect(decodeExplorerQuery(`v=1&lw=${lw}`).lineWidth).toBe(lw);
      const q = encodeExplorerQuery({ ...DEFAULT_EXPLORER_STATE, lineWidth: lw });
      expect(encodeExplorerQuery(decodeExplorerQuery(q))).toBe(q); // still canonical
    }
  });

  it('floors at the smallest drawable width and ignores junk', () => {
    expect(decodeExplorerQuery('v=1&lw=0').lineWidth).toBe(MIN_LINE_SCALE);
    expect(decodeExplorerQuery('v=1&lw=-4').lineWidth).toBe(MIN_LINE_SCALE);
    expect(decodeExplorerQuery('v=1&lw=fat').lineWidth).toBeUndefined();
    expect(clampLineScale(Number.NaN)).toBe(DEFAULT_LINE_SCALE);
    // Snapped to two decimals so the round-trip is exact.
    expect(clampLineScale(1.23456)).toBe(1.23);
  });

  it('leaves pre-thickness links byte-identical', () => {
    for (const link of ['v=1', 'v=1&lv=4&e=2578&c=0100101100', 'v=1&lv=7&md=infinite']) {
      expect(encodeExplorerQuery(decodeExplorerQuery(link))).toBe(link);
    }
  });
});


/**
 * Tap-to-trace (`tc=`) — additive the other way round from its neighbours: the
 * default is ON, so only switching it OFF may write anything. That is what
 * keeps every link written before the feature existed decoding unchanged.
 */
describe('tap-to-trace in the URL', () => {
  it('writes nothing while on, and round-trips when off', () => {
    expect(DEFAULT_EXPLORER_STATE.trace).toBeUndefined();
    expect(encodeExplorerQuery(DEFAULT_EXPLORER_STATE)).toBe(`v=${CODEC_VERSION}`);
    expect(encodeExplorerQuery({ ...DEFAULT_EXPLORER_STATE, trace: true })).toBe(
      `v=${CODEC_VERSION}`,
    );

    const off = encodeExplorerQuery({ ...DEFAULT_EXPLORER_STATE, trace: false });
    expect(off).toBe(`v=${CODEC_VERSION}&tc=0`);
    const back = decodeExplorerQuery(off);
    expect(back.trace).toBe(false);
    expect(encodeExplorerQuery(back)).toBe(off); // canonical
  });

  it('treats anything but 0/false as on', () => {
    expect(decodeExplorerQuery('v=1').trace).toBeUndefined();
    expect(decodeExplorerQuery('v=1&tc=1').trace).toBeUndefined();
    expect(decodeExplorerQuery('v=1&tc=nope').trace).toBeUndefined();
    expect(decodeExplorerQuery('v=1&tc=false').trace).toBe(false);
  });

  it('leaves pre-trace links byte-identical', () => {
    for (const link of ['v=1', 'v=1&lv=4&e=2578&c=0100101100&md=infinite']) {
      expect(encodeExplorerQuery(decodeExplorerQuery(link))).toBe(link);
    }
  });

  it('drops `no=` from links written while midpoint clipping existed', () => {
    // The feature is gone, so the key is read as junk and simply falls away
    // rather than making the rest of an old link unreadable.
    const back = decodeExplorerQuery('v=1&lv=4&e=2578&c=0100101100&md=infinite&no=1');
    expect(back.level).toBe(4);
    expect(back.mode).toBe('infinite');
    expect(encodeExplorerQuery(back)).toBe('v=1&lv=4&e=2578&c=0100101100&md=infinite');
  });
});

describe('tk / tg / fx (ticker, transition graph, find ceiling)', () => {
  it('says nothing while the ticker and the graph are both off', () => {
    const q = encodeExplorerQuery(DEFAULT_EXPLORER_STATE);
    expect(q).not.toContain('tk=');
    expect(q).not.toContain('tg=');
    expect(q).not.toContain('fx=');
  });

  it('round-trips a shown ticker and a shown graph, canonically', () => {
    const q = encodeExplorerQuery({
      ...DEFAULT_EXPLORER_STATE,
      showTicker: true,
      showTransitions: true,
    });
    expect(q).toContain('tk=1');
    expect(q).toContain('tg=1');
    const back = decodeExplorerQuery(q);
    expect(back.showTicker).toBe(true);
    expect(back.showTransitions).toBe(true);
    expect(encodeExplorerQuery(back)).toBe(q);
  });

  it('omits a ticker and a graph that are off, whichever way they got there', () => {
    const q = encodeExplorerQuery({
      ...DEFAULT_EXPLORER_STATE,
      showTicker: false,
      showTransitions: false,
    });
    expect(q).toBe(`v=${CODEC_VERSION}`);
    expect(decodeExplorerQuery('tk=0').showTicker).toBeUndefined();
  });

  it('round-trips a non-default find ceiling and clamps nonsense', () => {
    const q = encodeExplorerQuery({ ...DEFAULT_EXPLORER_STATE, findCeiling: 120_000 });
    expect(q).toContain('fx=120000');
    expect(decodeExplorerQuery(q).findCeiling).toBe(120_000);
    expect(encodeExplorerQuery(decodeExplorerQuery(q))).toBe(q);

    // The default is the absence of the param, not a written-out value.
    expect(
      encodeExplorerQuery({ ...DEFAULT_EXPLORER_STATE, findCeiling: DEFAULT_FIND_CEILING }),
    ).not.toContain('fx=');
    // Deliberately NO ceiling: a reader who wants a million-tile pass may have
    // one, and pays for it in seconds rather than being told no.
    expect(decodeExplorerQuery('v=1&fx=99999999').findCeiling).toBe(99_999_999);
    expect(decodeExplorerQuery('v=1&fx=1').findCeiling).toBe(MIN_FIND_CEILING);
    expect(decodeExplorerQuery('v=1&fx=banana').findCeiling).toBeUndefined();
  });

  it('round-trips the found-circuit hold, with 0 meaning no limit', () => {
    const q = encodeExplorerQuery({ ...DEFAULT_EXPLORER_STATE, foundHold: 2500 });
    expect(q).toContain('fh=2500');
    expect(decodeExplorerQuery(q).foundHold).toBe(2500);
    expect(encodeExplorerQuery(decodeExplorerQuery(q))).toBe(q);

    // No limit is the default, so it is the ABSENCE of the param.
    expect(encodeExplorerQuery({ ...DEFAULT_EXPLORER_STATE, foundHold: 0 })).not.toContain('fh=');
    expect(decodeExplorerQuery('v=1').foundHold).toBeUndefined();
    // A negative or nonsense hold normalizes to "no limit" — which this codec
    // spells as the ABSENCE of the param, not as a written-out zero.
    expect(decodeExplorerQuery('v=1&fh=-5').foundHold).toBeUndefined();
    expect(encodeExplorerQuery(decodeExplorerQuery('v=1&fh=-5'))).toBe('v=1');
  });

  it('leaves links written before any of this byte-identical', () => {
    for (const link of ['v=1', 'v=1&e=2578&c=0100101100&md=infinite']) {
      expect(encodeExplorerQuery(decodeExplorerQuery(link))).toBe(link);
    }
  });

  it('reads an old `fc=1&pf=1` link as the state it always meant', () => {
    // Find-all and persist are default-ON now, so the keys that used to turn
    // them on say nothing new and drop out of the canonical form.
    const back = decodeExplorerQuery('v=1&e=2578&c=0100101100&md=infinite&fc=1&pf=1');
    expect(explorerFindCircuits(back)).toBe(true);
    expect(explorerPersistFound(back)).toBe(true);
    expect(encodeExplorerQuery(back)).toBe('v=1&e=2578&c=0100101100&md=infinite');
  });
});

describe('tcl (trace colouring by shared supertile)', () => {
  it('is omitted for the rainbow and round-trips the ancestry colouring', () => {
    expect(encodeExplorerQuery(DEFAULT_EXPLORER_STATE)).not.toContain('tcl=');
    const q = encodeExplorerQuery({ ...DEFAULT_EXPLORER_STATE, traceColour: 'ancestor' });
    expect(q).toContain('tcl=a');
    const back = decodeExplorerQuery(q);
    expect(back.traceColour).toBe('ancestor');
    expect(encodeExplorerQuery(back)).toBe(q);
    expect(decodeExplorerQuery('tcl=x').traceColour).toBeUndefined();
  });
});

describe('tp / tw (drawing a chase from its pyramid)', () => {
  it('omits the defaults and round-trips a threshold, never, and a width', () => {
    const q0 = encodeExplorerQuery(DEFAULT_EXPLORER_STATE);
    expect(q0).not.toContain('tp=');
    expect(q0).not.toContain('tw=');
    expect(encodeExplorerQuery({ ...DEFAULT_EXPLORER_STATE, pyramidAt: DEFAULT_PYRAMID_AT, trailWidth: DEFAULT_TRAIL_WIDTH })).toBe(q0);
    const q = encodeExplorerQuery({ ...DEFAULT_EXPLORER_STATE, pyramidAt: 10_000, trailWidth: 0.5 });
    expect(q).toContain('tp=10000');
    expect(q).toContain('tw=0.5');
    const back = decodeExplorerQuery(q);
    expect(back.pyramidAt).toBe(10_000);
    expect(back.trailWidth).toBe(0.5);
    expect(encodeExplorerQuery(back)).toBe(q);
    expect(decodeExplorerQuery('tp=0').pyramidAt).toBe(0);
    expect(decodeExplorerQuery('tp=0&tw=0.02').trailWidth).toBe(0.02);
    // Out of range is clamped; nonsense is dropped.
    expect(decodeExplorerQuery('tp=5').pyramidAt).toBe(1000);
    expect(decodeExplorerQuery('tw=99').trailWidth).toBe(3);
    // Clamped to the least width, which is the default.
    expect(decodeExplorerQuery('tw=0.0001').trailWidth).toBeUndefined();
    expect(decodeExplorerQuery('tp=x&tw=y').pyramidAt).toBeUndefined();
    expect(decodeExplorerQuery('tp=x&tw=y').trailWidth).toBeUndefined();
  });
});
