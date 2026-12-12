import { dataHome } from '../lib/core.mjs';
import { installManagement } from './dsh-management.mjs';
// A separate lifecycle lets control load without resetting running task observers.
export const name = 'merit-vibe-management';
export function apply(ctx) { installManagement(ctx,dataHome()); }
