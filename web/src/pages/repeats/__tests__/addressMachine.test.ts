import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { addressHref, addressProgram, addressRows, addressTape, pack } from '../addressMachine';
import { circuitAt, findCircuits, type Circuit, type Hit } from '../circuit';
import { HEXMACHINE_URL } from '../machine';
import { ringForm } from '../word';
import { runMachine } from './hexmachine';

const RULE = [0, 2, 3, 4, 6, 8];

const WANTED = [
  ['140000001', 5, 57],
  ['140000001', 6, 447],
  ['140000001', 7, 3090],
  ['140000001', 4, 303],
  ['120000001', 5, 516],
  ['141000001', 5, 297],
] as const;

const found: { combo: string; hit: Hit; circuit: Circuit }[] = [];

beforeAll(() => {
  for (const [combo, level, length] of WANTED) {
    const [hit] = findCircuits({ subset: RULE, combo, level, length });
    found.push({ combo, hit, circuit: circuitAt(RULE, combo, hit) });
  }
}, 120000);

const rowsOf = (text: string): string[] => text.split('\n').filter((l) => l.includes('->'));
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

describe('the address machine', () => {
  it('has 97 states and 1,125 rows', () => {
    const rows = rowsOf(addressRows(RULE, '140000001').join('\n'));
    expect(rows).toHaveLength(1125);
    expect(new Set(rows.map((r) => r.split(' ')[0])).size).toBe(97);
  });

  it('writes the address from the tile up, each cell beside the slot it starts with', () => {
    expect(addressTape({ root: 'Gamma', id: '0.6.0.5.5', entry: 5 })).toBe('tape =>5 [>5] $ Psi.5 =5 Psi.5 =5 Phi.0 =0 Pi.6 =6 Gamma.0 =0');
  });

  it.each(WANTED.map(([combo, , length], i) => [length, combo, i] as const))('draws the %i of %s and halts', (length, combo, i) => {
    const { hit, circuit } = found[i];
    expect(circuit.word).toHaveLength(length);
    const r = runMachine(addressProgram(RULE, combo, hit));
    expect(r.end).toBe('halt');
    expect(r.word).toHaveLength(length);
    expect(ringForm(r.word)).toBe(ringForm(circuit.word));
    // the tape is the one it started with
    expect(r.left.join(' ')).toBe(addressTape(hit).replace(/^tape /, '').replace(/[[\]]/g, ''));
  });

  it('differs between combinations in the rows that draw a tile alone', () => {
    const a = addressRows(RULE, '140000001'), b = addressRows(RULE, '120000001');
    expect(a).toHaveLength(b.length);
    const differ = a.filter((row, i) => row !== b[i]);
    expect(differ.length).toBeGreaterThan(0);
    for (const row of differ) expect(row).toMatch(/^in\d /);
  });

  // the rows hexmachine's tools/address.js writes for these combinations, at its commit 5662cac
  it.each([
    ['140000001', '8312b2d7a9f0b19268915566779a83aca55d3b8e78e7f916ae9c03bc0e5f4285'],
    ['120000001', 'b9045f252cb66ef5b0190d66b0f974f6c20c54ddd502470f5e50a7009586a43d'],
    ['141000001', '618b8790fc80463b9b524397e519d813344e48967e15f6ade7453df45eab4a51'],
  ])('writes the rows of %s that hexmachine does', (combo, hash) => {
    expect(sha(addressRows(RULE, combo).join('\n'))).toBe(hash);
  });

  const tool = join(homedir(), 'projects/hexmachine/tools/address.js');
  it.skipIf(!existsSync(tool))('writes the rows and the tape that hexmachine\'s generator does', () => {
    interface Tool {
      exitsOf(combo: string): unknown;
      rows(exits: unknown): string[];
      addressOf(root: string, id: string): string[];
      program(exits: unknown, tile: { entry: number; address: string[] }, title?: string): string;
    }
    const address = createRequire(import.meta.url)(tool) as Tool;
    for (const combo of ['000000000', '000001101', '001100100', '111000001', '120000001', '140000001', '141000001']) {
      expect(addressRows(RULE, combo)).toEqual(address.rows(address.exitsOf(combo)));
    }
    for (const { combo, hit } of found) {
      const tile = { entry: hit.entry, address: address.addressOf(hit.root, hit.id) };
      expect(addressProgram(RULE, combo, hit, 'a title')).toBe(address.program(address.exitsOf(combo), tile, 'a title'));
    }
  });
});

describe('the address machine link', () => {
  it('is the program deflated, in base64url after ~', async () => {
    const { combo, hit } = found[0];
    const href = await addressHref(RULE, combo, hit, 57);
    expect(href.startsWith(`${HEXMACHINE_URL}#~`)).toBe(true);
    const packed = href.slice(HEXMACHINE_URL.length + 2);
    expect(packed).toMatch(/^[A-Za-z0-9_-]+$/);
    const text = inflateRawSync(Buffer.from(packed, 'base64url')).toString('utf8');
    expect(text).toBe(addressProgram(RULE, combo, hit, 'Spectre address machine, rule 023468, combination 140000001: 57 tiles.'));
    expect(href.length).toBeLessThan(8000);
  });

  it('is the bytes themselves when deflating does not shorten them', async () => {
    expect(await pack('ab')).toBe('YWI');
  });

  const link = join(homedir(), 'projects/hexmachine/link.js');
  it.skipIf(!existsSync(link))('is unpacked by hexmachine itself', async () => {
    const { unpack } = createRequire(import.meta.url)(link) as { unpack(hash: string): Promise<string> };
    for (const { combo, hit } of found) {
      const href = await addressHref(RULE, combo, hit, hit.length);
      expect(await unpack(href.slice(HEXMACHINE_URL.length + 1))).toContain(addressProgram(RULE, combo, hit));
    }
  });
});
