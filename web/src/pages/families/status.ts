/**
 * What is known about each combination of 023468, and each of its families,
 * read from `public/data/families/hex-<rule>-status.json`. The file is data
 * alone, so a result can be dropped into it without touching the page:
 *
 *   {
 *     "rule": "023468",
 *     "default":  { "state": "computed", "level": 10, "source": "docs/FOUNDATIONS.md", "note": "…" },
 *     "combos":   { "110000001": { "state": "computed", "level": 15, "source": "…", "note": "…", "missedWords": 0 } },
 *     "families": { "110000001/3": { "state": "proved", "source": "docs/HARMONIC_PROOF.md", "note": "…" } }
 *   }
 *
 * `state` is one of `STATES`; `level` goes with `certified` and `computed`
 * (to that level), and is left out for `proved` and `open`. `missedWords`,
 * for a combination, counts the circuit words born in it that name no place
 * of the Foundations sweep (two words closing in one place are kept as one
 * there), so its family count is a floor; absent where not yet counted. A family is
 * named `<combination>/<id>`, its id the Foundations page's (`circuit=` in
 * that page's address). A combination takes `default` unless `combos` names
 * it; a family takes its combination's unless `families` names it.
 */

export const STATES = ['proved', 'certified', 'computed', 'open'] as const;
export type State = (typeof STATES)[number];

export interface Status {
  readonly state: State;
  readonly level?: number;
  /** The write-up or script it comes from. */
  readonly source?: string;
  readonly note?: string;
  /** Circuit words born in the combination that name no place of the sweep; absent where not yet counted. */
  readonly missedWords?: number;
}

export interface StatusFile {
  readonly rule: string;
  readonly default: Status;
  readonly combos: Readonly<Record<string, Status>>;
  readonly families: Readonly<Record<string, Status>>;
}

const isStatus = (x: unknown): x is Status => {
  const s = x as Status | null;
  const count = (n: number | undefined, from: number): boolean => n === undefined || (Number.isInteger(n) && n >= from);
  return !!s && (STATES as readonly string[]).includes(s.state) && count(s.level, 1) && count(s.missedWords, 0);
};

/** The file checked: every entry a status, so a bad drop-in fails loudly rather than showing nothing. */
export function readStatus(x: unknown): StatusFile {
  const f = x as StatusFile;
  if (!f || typeof f.rule !== 'string' || !isStatus(f.default)) throw new Error('the status file has no rule or default');
  for (const [k, s] of [...Object.entries(f.combos ?? {}), ...Object.entries(f.families ?? {})]) if (!isStatus(s)) throw new Error(`the status of ${k} is not one of ${STATES.join(', ')}`);
  return { rule: f.rule, default: f.default, combos: f.combos ?? {}, families: f.families ?? {} };
}

export const comboStatus = (f: StatusFile, combo: string): Status => f.combos[combo] ?? f.default;
export const familyStatus = (f: StatusFile, combo: string, id: number): Status => f.families[`${combo}/${id}`] ?? comboStatus(f, combo);

/** `proved`, `certified to level 12`, `computed to level 10`, `open`. */
export const statusText = (s: Status): string => (s.level !== undefined && (s.state === 'certified' || s.state === 'computed') ? `${s.state} to level ${s.level}` : s.state);

/** Ordered from most to least established; within a state, the higher level first. */
export const statusRank = (s: Status): number => STATES.indexOf(s.state) * 1000 - (s.level ?? 0);

export const statusTitle = (s: Status): string =>
  [statusText(s), s.note, s.source, s.missedWords === undefined ? 'words missed by the sweep: not yet counted' : `words missed by the sweep: ${s.missedWords}`].filter(Boolean).join('\n');
