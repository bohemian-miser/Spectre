import { describe, expect, it } from 'vitest';
import { RECORD, chunkOf, packRecord, unpackRecord, unpackBytes, type Packed } from '../packed';
import { gzipSync } from 'node:zlib';

const X: Packed = { L0: 7, p: 2, verify: 'neighbour', infinite: 'yes', failed: false, commute: 6, loopLevels: [0, 3, 4, 9], crossings: 114, catalogue: 249, always: 11, never: 0, depends: 105, dependsGrowing: 104, cornerLoops: 36, levels: 10 };

describe('packed stability records', () => {
  it('a record comes back as it went in', () => {
    const buf = new DataView(new ArrayBuffer(RECORD * 3));
    const none: Packed = { L0: null, p: null, verify: null, infinite: null, failed: true, commute: -1, loopLevels: [], crossings: 60000, catalogue: null, always: null, never: null, depends: null, dependsGrowing: null, cornerLoops: 0, levels: 31 };
    packRecord(buf, RECORD, X);
    packRecord(buf, 2 * RECORD, none);
    expect(unpackRecord(buf, RECORD)).toEqual(X);
    expect(unpackRecord(buf, 2 * RECORD)).toEqual(none);
  });

  it('refuses a value that does not fit', () => {
    const buf = new DataView(new ArrayBuffer(RECORD));
    expect(() => packRecord(buf, 0, { ...X, depends: 300 })).toThrow();
  });

  it('a combination is found in the chunk of its first two digits, at its place among the rest in mixed radix', () => {
    const counts = [5, 5, 5, 5, 5, 5, 5, 5, 5];
    expect(chunkOf('000000000', counts)).toEqual({ chunk: '00', at: 0, size: 5 ** 7 });
    expect(chunkOf('410000001', counts)).toEqual({ chunk: '41', at: 1, size: 5 ** 7 });
    expect(chunkOf('004444444', counts)).toEqual({ chunk: '00', at: 5 ** 7 - 1, size: 5 ** 7 });
    expect(chunkOf('012', [2, 3, 3])).toEqual({ chunk: '01', at: 2, size: 3 });
  });

  it('reads gzip or plain bytes', async () => {
    const buf = new DataView(new ArrayBuffer(RECORD));
    packRecord(buf, 0, X);
    const raw = new Uint8Array(buf.buffer);
    for (const bytes of [raw, new Uint8Array(gzipSync(raw))]) {
      const out = await unpackBytes(bytes.slice().buffer);
      expect(unpackRecord(new DataView(out), 0)).toEqual(X);
    }
  });
});

describe('the committed chunks of 01234568', () => {
  it('hold, for each listed combination, what index.json lists for it', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { readRows } = await import('../data');
    const dir = resolve(__dirname, '../../../../public/data/stability');
    const index = JSON.parse(readFileSync(resolve(dir, 'index.json'), 'utf8'));
    const summary = JSON.parse(readFileSync(resolve(dir, '01234568/summary.json'), 'utf8'));
    expect(summary.swept).toBe(1953125);
    const rows = readRows(index).filter((r) => r.rule === '01234568');
    expect(rows.length).toBeGreaterThan(1000);
    const views = new Map<string, DataView>();
    for (const r of rows.filter((_, i) => i % 7 === 0)) {
      const { chunk, at } = chunkOf(r.combo, summary.counts);
      if (!views.has(chunk)) views.set(chunk, new DataView(await unpackBytes(new Uint8Array(readFileSync(resolve(dir, `01234568/${chunk}.bin.gz`))).buffer)));
      const x = unpackRecord(views.get(chunk)!, at * RECORD);
      expect([x.L0, x.p, x.crossings, x.cornerLoops, x.catalogue, x.verify, x.always, x.never, x.depends, x.dependsGrowing, x.infinite, x.commute, x.levels])
        .toEqual([r.L0, r.p, r.crossings, r.cornerLoops, r.catalogue, r.verify, r.always, r.never, r.depends, r.dependsGrowing, r.infinite, r.commute, r.levels]);
      expect(x.failed).toBe(r.checks !== '');
    }
  });
});
