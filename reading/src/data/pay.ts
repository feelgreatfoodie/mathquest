import { EARNED_MAX, READ_BOOKS_MAX, RECENT_AWARD_IDS } from '../engine/constants';
import { capped, type AwardKind, type Caps } from '../engine/gems';

/** One pause or one chest to pay. `id` is new for each, so a retry of a commit that landed pays once. */
export interface Award {
  id: string;
  kind: AwardKind;
  base: number;
  /** On a chest: the book that was finished. */
  bookId?: string;
}

/** reading/state without `updatedAt`. */
export interface StoredState {
  readingGemsToday: { date: string; earned: number };
  reads: Record<string, number>;
  recentAwardIds: string[];
}

export const EMPTY_STATE: StoredState = { readingGemsToday: { date: '', earned: 0 }, reads: {}, recentAwardIds: [] };

/**
 * The day an award counts against: the stored day when it is later than the device's (both YYYY-MM-DD), so a device clock
 * set back never resets the cap, as in Math Quest (src/engine/game.ts). The rules hold the stored day within 1 day of the
 * server's (readingDayOk).
 */
export const capDay = (storedDay: string, today: string): string => (storedDay > today ? storedDay : today);

/**
 * What paying an award does to the stored state, or null when it was already paid. `today` is the day it is paid, so a late
 * award counts against today and never moves the date back.
 */
export function pay(state: StoredState, award: Award, caps: Caps, today: string): { gems: number; next: StoredState } | null {
  if (state.recentAwardIds.includes(award.id)) return null;
  const day = capDay(state.readingGemsToday.date, today);
  const earned = state.readingGemsToday.date === day ? state.readingGemsToday.earned : 0;
  const gems = capped(award.base, award.kind, earned, caps);
  const reads = { ...state.reads };
  const book = award.kind === 'chest' ? award.bookId : undefined;
  if (book && (book in reads || Object.keys(reads).length < READ_BOOKS_MAX)) reads[book] = (reads[book] ?? 0) + 1;
  return {
    gems,
    next: {
      readingGemsToday: { date: day, earned: Math.min(EARNED_MAX, earned + gems) },
      reads,
      recentAwardIds: [...state.recentAwardIds, award.id].slice(-RECENT_AWARD_IDS),
    },
  };
}
