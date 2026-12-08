/**
 * Spectra worker: a rule's spectrum sweep, the tiling's diffraction, and one
 * combination's circuits measured on drawn patches
 * (`pages/spectra/compute.ts`). Each request carries an id that its replies
 * echo, so the page can drop replies to a request it has replaced.
 */
import { circuitScattering, diffraction, measure, sweep, type CircuitScattering, type Diffraction, type Measured, type SweepRow } from '../pages/spectra/compute';

export type SpectraRequest =
  | { readonly id: number; readonly kind: 'sweep'; readonly rule: string }
  | { readonly id: number; readonly kind: 'diffraction'; readonly level: number; readonly kMax: number; readonly n: number }
  | { readonly id: number; readonly kind: 'measure'; readonly rule: string; readonly combo: string; readonly levels: readonly number[] };

export type SpectraReply =
  | { readonly id: number; readonly sweep: SweepRow[] }
  | { readonly id: number; readonly row: number; readonly of: number }
  | { readonly id: number; readonly diffraction: Diffraction }
  | { readonly id: number; readonly measured: Measured }
  | { readonly id: number; readonly scattering: CircuitScattering | null }
  | { readonly id: number; readonly done: true }
  | { readonly id: number; readonly error: string };

type WorkerScope = {
  onmessage: ((event: MessageEvent<SpectraRequest>) => void) | null;
  postMessage(message: SpectraReply): void;
};

const scope = globalThis as unknown as WorkerScope;

scope.onmessage = (event) => {
  const m = event.data;
  try {
    if (m.kind === 'sweep') scope.postMessage({ id: m.id, sweep: sweep(m.rule) });
    else if (m.kind === 'diffraction') scope.postMessage({ id: m.id, diffraction: diffraction(m.level, m.kMax, m.n, 8, (row) => { if (row % 8 === 0) scope.postMessage({ id: m.id, row, of: m.n }); }) });
    else {
      const rule = [...m.rule].map(Number);
      const all = measure(rule, m.combo, m.levels, (measured) => scope.postMessage({ id: m.id, measured }));
      const top = all.reduce<Measured | null>((b, x) => (x.length > 0 && (!b || x.length > b.length) ? x : b), null);
      scope.postMessage({ id: m.id, scattering: top ? circuitScattering(rule, m.combo, top.level, top.gyration) : null });
    }
    scope.postMessage({ id: m.id, done: true });
  } catch (err) {
    scope.postMessage({ id: m.id, error: err instanceof Error ? err.message : String(err) });
  }
};
