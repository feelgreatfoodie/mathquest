import { describe, expect, it } from 'vitest';
import { dayKey as mqDayKey } from '../../../src/engine/game';
import { dayKey } from './dayKey';

// 20 dates, with both sides of the US DST changes (2026-03-08 and 2026-11-01) and the ends of months and years.
const DATES: [number, number, number, number, number][] = [
  [2026, 0, 1, 0, 0], [2026, 0, 31, 23, 59], [2026, 1, 28, 12, 0], [2028, 1, 29, 12, 0], [2026, 2, 7, 23, 59],
  [2026, 2, 8, 0, 0], [2026, 2, 8, 1, 59], [2026, 2, 8, 3, 0], [2026, 2, 8, 23, 59], [2026, 3, 30, 23, 0],
  [2026, 5, 15, 12, 30], [2026, 8, 9, 5, 5], [2026, 9, 31, 23, 59], [2026, 10, 1, 0, 0], [2026, 10, 1, 1, 30],
  [2026, 10, 1, 23, 59], [2026, 10, 2, 0, 0], [2026, 11, 31, 23, 59], [2027, 0, 1, 0, 0], [2030, 6, 4, 18, 45],
];

describe('dayKey', () => {
  it('equals Math Quest’s dayKey on 20 dates, DST changes included', () => {
    expect(DATES).toHaveLength(20);
    for (const parts of DATES) {
      const ms = new Date(...parts).getTime();
      expect(dayKey(ms), parts.join('-')).toBe(mqDayKey(ms));
    }
  });
});
