/** A walk from a spec `<name>=<type>:<level>:<octal address>:<entry edge>` or `<name>=<type>:<level>:<octal prefix>/<edge>:<marks>` (a crossing on an edge of the supertile at the prefix). */
import { DOWN, CHILD, tIndex, pairOf, walk, fromTop, type Walk } from './walker-machine';

export function startWalk(rule: string, combo: string, spec: string): { name: string; w: Walk } | null {
  const pair = pairOf(rule, combo);
  const [name, rest] = spec.split('=');
  const [type, lv, addr, tail] = rest.split(':');
  const L = Number(lv), root = tIndex.get(type)!;
  let id: number, entry: number;
  if (addr.includes('/')) {
    const [prefix, edge] = addr.split('/');
    let t = root, e = Number(edge);
    id = 0;
    for (const d of prefix) { id = id * 8 + Number(d); t = CHILD[t][Number(d)]; }
    for (const x of tail) { const p = DOWN[t * 6 + e][Number(x)]; id = id * 8 + p.s; t = CHILD[t][p.s]; e = p.e; }
    entry = e;
  } else { id = parseInt(addr, 8); entry = Number(tail); }
  const w = walk(pair, root, L, id, entry);
  return w ? { name, w: fromTop(pair, w) } : null;
}
