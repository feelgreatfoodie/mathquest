import { describe, expect, it } from 'vitest';
import { DEFAULT_CAPS } from './constants';
import { capped, chestBase, tapBase } from './gems';

const CAPS = { fullRate: 60, halfRate: 100 };

describe('gem table', () => {
  it('pays 1 for a first try, and 0 after "Try again", after help and for no tap', () => {
    expect((['firstTry', 'afterTryAgain', 'afterHelp', 'noTap'] as const).map(tapBase)).toEqual([1, 0, 0, 0]);
  });

  it('pays a chest of 1 to 3', () => {
    expect([chestBase(() => 0), chestBase(() => 0.5), chestBase(() => 0.999999)]).toEqual([1, 2, 3]);
  });

  it('caps a day at 15 in full and 30 at half', () => {
    expect(DEFAULT_CAPS).toEqual({ fullRate: 15, halfRate: 30 });
  });
});

describe('caps', () => {
  it('pays in full below the full rate: 59 plus a 2-gem tap is full rate', () => {
    expect(capped(2, 'tap', 59, CAPS)).toBe(2);
    expect(capped(8, 'chest', 0, CAPS)).toBe(8);
  });

  it('pays half, rounded up, from the full rate to the half rate', () => {
    expect(capped(1, 'tap', 60, CAPS)).toBe(1);
    expect(capped(2, 'tap', 60, CAPS)).toBe(1);
    expect([3, 4, 5, 6, 7, 8].map((n) => capped(n, 'chest', 99, CAPS))).toEqual([2, 2, 3, 3, 4, 4]);
  });

  it('over the half rate pays 0 for a tap and 1 for a chest', () => {
    expect(capped(2, 'tap', 100, CAPS)).toBe(0);
    expect(capped(8, 'chest', 100, CAPS)).toBe(1);
    expect(capped(8, 'chest', 400, CAPS)).toBe(1);
  });

  it('uses the grown-up’s caps: 10 and 20 with 10 earned, a first try pays 1', () => {
    expect(capped(2, 'tap', 10, { fullRate: 10, halfRate: 20 })).toBe(1);
  });

  it('pays an award queued before this update in full below the cap: a chest of 8, a tap of 2', () => {
    expect([capped(8, 'chest', 0, DEFAULT_CAPS), capped(2, 'tap', 0, DEFAULT_CAPS)]).toEqual([8, 2]);
  });

  it('only ever gives a whole number from 0 to 8: gems are added, never taken', () => {
    for (const base of [-5, -1, 0, 1, 2, 3, 8, 9, 50, 2.7, Number.NaN]) {
      for (const kind of ['tap', 'chest'] as const) {
        for (const earned of [0, 59, 60, 99, 100, 1000]) {
          const n = capped(base, kind, earned, CAPS);
          expect(Number.isInteger(n) && n >= 0 && n <= 8, `${base} ${kind} ${earned} -> ${n}`).toBe(true);
        }
      }
    }
  });
});
