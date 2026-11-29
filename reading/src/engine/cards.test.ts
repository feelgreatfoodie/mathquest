import { Rating } from 'ts-fsrs';
import { describe, expect, it } from 'vitest';
// Test files are outside Reading's import graph, so they may read Math Quest's scheduler.
import { newCardState, review, toStored as mqToStored, fromStored as mqFromStored } from '../../../src/engine/scheduler';
import { RATING, newCard, reviewFsrs } from './cards';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 5, 18);

describe('Reading FSRS', () => {
  it('rates first try Good, after "Try again" Hard, after help Again, and no tap not at all', () => {
    expect(RATING).toEqual({ firstTry: Rating.Good, afterTryAgain: Rating.Hard, afterHelp: Rating.Again, noTap: null });
    const stored = newCard('w-hop', T0).fsrs;
    expect(reviewFsrs(stored, 'noTap', T0 + DAY)).toBe(stored);
  });

  it('stores the same keys as Math Quest', () => {
    const mine = newCard('w-hop', T0).fsrs;
    expect(Object.keys(mine).sort()).toEqual(Object.keys(mqToStored(mqFromStored(newCardState('x', T0).fsrs))).sort());
    expect(mine).toEqual(newCardState('x', T0).fsrs);
  });

  it('has Math Quest’s parameters: the same reviews give the same cards', () => {
    let mine = newCard('w-hop', T0).fsrs;
    let theirs = newCardState('w-hop', T0);
    const run = ['firstTry', 'firstTry', 'afterTryAgain', 'afterHelp', 'firstTry', 'firstTry', 'firstTry', 'firstTry', 'firstTry', 'firstTry'] as const;
    run.forEach((outcome, i) => {
      // Longer gaps as it goes, so the 120-day cap and the fuzz both take part.
      const now = T0 + (i + 1) ** 3 * DAY;
      mine = reviewFsrs(mine, outcome, now);
      theirs = review(theirs, RATING[outcome]!, 1000, true, now);
      expect(mine, `review ${i}`).toEqual(theirs.fsrs);
    });
  });
});
