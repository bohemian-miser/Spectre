/**
 * How far the Depoked mode has gone: the metatiles of levels up to `top`
 * after `iteration` steps from the full ones, stable above; Infinity draws
 * every level stable. `levels`, if given, is each level's own number of
 * steps at that iteration (a page whose iterations take every level's
 * pokes off before any corner circle, `depoke/model.ts`).
 */
export interface DepokeStep { readonly iteration: number; readonly top: number; readonly levels?: readonly number[] }
export const STABLE: DepokeStep = { iteration: Infinity, top: -1 };

/** The steps level L has taken at `at`. */
export const stepsAt = (at: DepokeStep, L: number): number => (at.iteration < Infinity ? at.levels?.[L] ?? at.iteration : Infinity);
