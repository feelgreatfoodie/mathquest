import { describe, expect, it } from 'vitest';
import { DEFAULT_CAPS } from '../engine/constants';
import { capDay, pay, type Award, type StoredState } from './pay';

// The day an award counts against (VECTOR ruling). Made-up ids and dates.
const CAPS = { fullRate: 60, halfRate: 100 };
const tap: Award = { id: 'a-new', kind: 'tap', base: 2 };
const stored = (date: string, earned: number): StoredState => ({ readingGemsToday: { date, earned }, reads: {}, recentAwardIds: [] });

describe('pay and the stored day', () => {
  it('keeps a stored day later than the device’s, and pays at its tier: a clock set back never resets the cap', () => {
    const paid = pay(stored('2026-11-30', 150), tap, CAPS, '2026-11-29')!;
    expect(paid.gems).toBe(0);
    expect(paid.next.readingGemsToday).toEqual({ date: '2026-11-30', earned: 150 });
  });

  it('pays in full again once the device’s day passes the stored one', () => {
    const paid = pay(stored('2026-11-29', 150), tap, CAPS, '2026-11-30')!;
    expect(paid.gems).toBe(2);
    expect(paid.next.readingGemsToday).toEqual({ date: '2026-11-30', earned: 2 });
  });

  it('would pay 0 for a stored day 5 years ahead, a date the rules refuse to store', () => {
    expect(pay(stored('2031-11-29', 150), tap, CAPS, '2026-11-29')!.gems).toBe(0);
  });

  it('over the new cap with 105 earned today: a tap pays 0, a chest 1, and neither lowers the count or the date', () => {
    const state = stored('2026-11-29', 105);
    const tapped = pay(state, tap, DEFAULT_CAPS, '2026-11-29')!;
    expect([tapped.gems, tapped.next.readingGemsToday]).toEqual([0, { date: '2026-11-29', earned: 105 }]);
    const chest = pay(state, { id: 'c-1', kind: 'chest', base: 3 }, DEFAULT_CAPS, '2026-11-29')!;
    expect([chest.gems, chest.next.readingGemsToday]).toEqual([1, { date: '2026-11-29', earned: 106 }]);
    expect(state.readingGemsToday).toEqual({ date: '2026-11-29', earned: 105 });
  });

  it('compares the days in one function', () => {
    expect([capDay('2026-11-30', '2026-11-29'), capDay('2026-11-28', '2026-11-29'), capDay('', '2026-11-29')]).toEqual(['2026-11-30', '2026-11-29', '2026-11-29']);
  });
});
