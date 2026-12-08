/**
 * How far the Depoked mode has gone: the metatiles of levels up to `top`
 * after `iteration` steps from the full ones, stable above; Infinity draws
 * every level stable.
 */
export interface DepokeStep { readonly iteration: number; readonly top: number }
export const STABLE: DepokeStep = { iteration: Infinity, top: -1 };
