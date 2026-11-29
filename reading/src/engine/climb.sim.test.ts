import { describe, expect, it } from 'vitest';
import { ALL_WORDS, simulate } from './simulate';

// The climb simulation (plan D7), on stand-in words (simBooks.ts). No pace is a target: the test holds that the climb never
// deadlocks, and pins today's session count so a change to it is seen. On the literal PDR 4.5 rule a word climbs to step 1
// and is never paused again.
const LONG = 300;
/** The session at which every word is learned; 0 when some word still is not after `LONG`. */
const sessionsToLearnAll = (booksPerSession: number) => simulate(LONG, null, booksPerSession).learned.indexOf(ALL_WORDS.length) + 1;

describe('the climb', () => {
  it('never deadlocks for a reader who taps right at step time, 1 book a session', () => {
    const r = simulate(LONG, null, 1);
    expect({ learned: r.learned.at(-1), steps: r.steps }).toEqual({ learned: ALL_WORDS.length, steps: Object.fromEntries(ALL_WORDS.map((w) => [w, 4])) });
  });

  it('takes 180 sessions of 1 book to learn all the stand-in words (a regression value)', () => {
    expect([ALL_WORDS.length, sessionsToLearnAll(1)]).toEqual([17, 180]);
  });

  it('reports the sessions it takes at 1, 2 and 3 books a session', () => {
    for (const books of [1, 2, 3]) console.log(`in-time reader, ${books} book(s) a session: all ${ALL_WORDS.length} words learned at session ${sessionsToLearnAll(books)}`);
  });

  it('reports a 2.5 second tapper at 1, 2 and 3 books (a report for TENSOR, not a pass or fail)', () => {
    for (const books of [1, 2, 3]) {
      const r = simulate(LONG, 2500, books);
      const steps = Object.values(r.steps);
      console.log(`2.5 s tapper, ${books} book(s) a session, ${LONG} sessions: ${r.learned.at(-1)} words learned; steps reached ${Math.min(...steps)} to ${Math.max(...steps)}; ${r.pauses} pauses`);
      expect(r.learned).toHaveLength(LONG);
    }
  });
});
