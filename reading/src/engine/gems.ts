import type { Outcome } from './cards';
import { AWARD_BASE_MAX, CHEST_MAX, CHEST_MIN, TAP_GEMS } from './constants';

// Reading's gems (PDR 4.7, plan D7 and ruling 1). Every amount is a whole number from 0 to 8: Reading only ever adds gems. An
// award queued on a device keeps the base it was made with, so the clamp is the old maximum, above today's chest.

export interface Caps {
  fullRate: number;
  halfRate: number;
}
export type AwardKind = 'tap' | 'chest';

export const tapBase = (outcome: Outcome): number => TAP_GEMS[outcome];
export const chestBase = (random: () => number = Math.random): number => CHEST_MIN + Math.floor(random() * (CHEST_MAX - CHEST_MIN + 1));

/**
 * What an award pays today. The tier is the day's total before the award: in full below `fullRate`, half rounded up below
 * `halfRate`, then 0 for a tap and 1 for a chest.
 */
export function capped(base: number, kind: AwardKind, earnedBefore: number, caps: Caps): number {
  const n = Number.isFinite(base) ? Math.min(AWARD_BASE_MAX, Math.max(0, Math.floor(base))) : 0;
  if (n === 0) return 0;
  if (earnedBefore < caps.fullRate) return n;
  if (earnedBefore < caps.halfRate) return Math.ceil(n / 2);
  return kind === 'chest' ? 1 : 0;
}
