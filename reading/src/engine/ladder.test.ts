import { describe, expect, it } from 'vitest';
import { newCard, type Outcome, type ReadingCard } from './cards';
import { STEP_WAITS_MS } from './constants';
import { applyPause, type SessionMark } from './ladder';

const at = (day: number) => new Date(2026, 0, day, 12).getTime();
/** One session: the outcomes of each pause of the word, in order. `x` is an unprompted error. */
function session(card: ReadingCard, day: number, ...pauses: (Outcome | { x: Outcome })[]): ReadingCard {
  let mark: SessionMark | undefined;
  for (const p of pauses) {
    const r = applyPause(card, typeof p === 'string' ? { outcome: p, unpromptedError: false } : { outcome: p.x, unpromptedError: true }, mark, at(day));
    card = r.card;
    mark = r.mark;
  }
  return card;
}
const atStep = (ladderStep: ReadingCard['ladderStep'], over: Partial<ReadingCard> = {}): ReadingCard => ({ ...newCard('w-hop', 0), ladderStep, ...over });

describe('the ladder', () => {
  it('moves up one step after 2 clean sessions, and one session counts once', () => {
    let c = session(atStep(1), 1, 'firstTry', 'firstTry', 'firstTry');
    expect([c.ladderStep, c.cleanSessionsAtStep]).toEqual([1, 1]);
    c = session(c, 2, 'firstTry', 'firstTry');
    expect([c.ladderStep, c.cleanSessionsAtStep]).toEqual([2, 0]);
  });

  it('does not count a session with any pause that was not first try', () => {
    for (const bad of ['afterHelp', 'noTap', 'afterTryAgain'] as const) {
      const c = session(atStep(1), 1, 'firstTry', bad, 'firstTry');
      expect([c.ladderStep, c.cleanSessionsAtStep], bad).toEqual([1, 0]);
    }
    const c = session(session(atStep(1), 1, 'firstTry'), 2, 'afterHelp');
    expect([c.ladderStep, c.cleanSessionsAtStep]).toEqual([1, 1]);
  });

  it('takes the move up back when a later pause of that session was not first try', () => {
    for (const bad of ['afterHelp', 'noTap', 'afterTryAgain'] as const) {
      const c = session(session(atStep(1), 1, 'firstTry'), 2, 'firstTry', bad);
      expect([c.ladderStep, c.cleanSessionsAtStep], bad).toEqual([1, 1]);
    }
    const error = session(session(atStep(1), 1, 'firstTry'), 2, 'firstTry', { x: 'afterHelp' });
    expect([error.ladderStep, error.cleanSessionsAtStep]).toEqual([1, 0]);
  });

  it('counts a right first tap after the narrator’s line as clean at steps 1 to 3 only (R4)', () => {
    const helped = (ladderStep: ReadingCard['ladderStep'], helpedFirstTap = true, unpromptedError = false) => {
      let card = atStep(ladderStep);
      for (const day of [1, 2]) card = applyPause(card, { outcome: 'afterHelp', unpromptedError, helpedFirstTap }, undefined, at(day)).card;
      return [card.ladderStep, card.learned, card.stats.afterHelp] as const;
    };
    expect([helped(1), helped(2), helped(3)]).toEqual([[2, false, 2], [3, false, 2], [4, false, 2]]);
    expect(helped(4)).toEqual([4, false, 2]);
    expect(helped(0)).toEqual([0, false, 2]);
    expect(helped(2, false)).toEqual([2, false, 2]);
    expect(helped(2, true, true)[0]).toBe(0);
  });

  it('waits 0, 2, 3, 4 and 5 seconds at steps 0 to 4 (R3)', () => {
    expect(STEP_WAITS_MS).toEqual([0, 2000, 3000, 4000, 5000]);
  });

  it('drops one step on an unprompted error and starts the count again, never below 0', () => {
    const c = session(atStep(3, { cleanSessionsAtStep: 1 }), 1, { x: 'afterTryAgain' });
    expect([c.ladderStep, c.cleanSessionsAtStep]).toEqual([2, 0]);
    expect(session(atStep(0), 1, { x: 'afterHelp' }).ladderStep).toBe(0);
  });

  it('is learned after a first try at step 4 on 2 different days, and stays at step 4', () => {
    let c = session(atStep(4), 1, 'firstTry', 'firstTry');
    expect([c.learned, c.firstTryDays]).toEqual([false, ['2026-01-01']]);
    c = session(c, 2, 'firstTry');
    expect(c.learned).toBe(true);
    c = session(c, 3, { x: 'afterTryAgain' });
    expect([c.learned, c.ladderStep]).toEqual([true, 4]);
  });

  it('keeps at most 5 first-try days', () => {
    let c = atStep(4);
    for (let d = 1; d <= 7; d++) c = session(c, d, 'firstTry');
    expect(c.firstTryDays).toEqual(['2026-01-03', '2026-01-04', '2026-01-05', '2026-01-06', '2026-01-07']);
  });

  it('counts every pause by its outcome', () => {
    const c = session(atStep(1), 1, 'firstTry', 'afterTryAgain', 'afterHelp', 'noTap', 'noTap');
    expect(c.stats).toEqual({ pauses: 5, firstTry: 1, afterTryAgain: 1, afterHelp: 1, noTap: 2 });
  });
});
