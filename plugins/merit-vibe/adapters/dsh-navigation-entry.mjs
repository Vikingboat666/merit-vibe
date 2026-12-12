import { dataHome } from '../lib/core.mjs';
import { installNavigation } from './dsh-navigation.mjs';
// Separate lifecycle: navigation can be enabled without replacing the live turn observer.
export const name = 'merit-vibe-navigation';
export function apply(ctx) { installNavigation(ctx, dataHome()); }
