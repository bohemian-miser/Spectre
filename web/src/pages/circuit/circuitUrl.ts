/**
 * A circuit in circuit.html's URL: the combination, the chain the
 * supertiles are named against, and one line of the circuit one level below
 * the level it closes at.
 *
 *     circuit.html?rule=258&combo=001010110&leaf=Delta&seed=7&level=43&node=1.3.0&a=17
 *
 * `links` (slot:Parent, joined by `_`) is the chain's first links when it
 * has any before its seeded part; `node` the slots of the line's supertile
 * up to the chain, lowest first, empty for the chain's own.
 */
import { HEX_TYPES, type HexType } from '../../core';
import type { CircuitRef } from '../../lib/hierarchy/expandCircuit';

export function circuitSearch(ref: CircuitRef): string {
  const q = new URLSearchParams();
  q.set('rule', ref.rule.join(''));
  q.set('combo', ref.combo);
  q.set('leaf', ref.chain.leaf);
  q.set('seed', String(ref.chain.seed));
  if (ref.chain.links.length) q.set('links', ref.chain.links.map((l) => `${l.slot}:${l.parent}`).join('_'));
  q.set('level', String(ref.level));
  q.set('node', ref.node.join('.'));
  q.set('a', String(ref.a));
  if (ref.corners) q.set('corners', ref.corners);
  return q.toString();
}

export const circuitHref = (base: string, ref: CircuitRef): string => `${base.endsWith('/') ? base : `${base}/`}circuit.html?${circuitSearch(ref)}`;

const isType = (s: string): s is HexType => (HEX_TYPES as readonly string[]).includes(s);
const whole = (s: string | null): number | null => (s !== null && /^\d+$/.test(s) ? Number(s) : null);

/** The circuit a URL names, or null if it names none. */
export function readCircuit(search: string): CircuitRef | null {
  const q = new URLSearchParams(search);
  const rule = q.get('rule') ?? '', combo = q.get('combo') ?? '', leaf = q.get('leaf') ?? 'Delta';
  const seed = whole(q.get('seed')), level = whole(q.get('level')), a = whole(q.get('a'));
  const node = q.get('node') ?? '';
  if (!/^[0-8]{1,9}$/.test(rule) || !/^[0-9]{9}$/.test(combo) || !isType(leaf) || seed === null || level === null || a === null || !/^(\d+(\.\d+)*)?$/.test(node)) return null;
  const links: { slot: number; parent: HexType }[] = [];
  for (const part of (q.get('links') ?? '').split('_').filter(Boolean)) {
    const [slot, parent] = part.split(':');
    if (whole(slot) === null || !isType(parent)) return null;
    links.push({ slot: Number(slot), parent });
  }
  return { rule: [...rule].map(Number), combo, chain: { leaf, links, seed }, level, node: node ? node.split('.').map(Number) : [], a, ...(q.get('corners') === 'circles' && { corners: 'circles' as const }) };
}
