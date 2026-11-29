import { describe, expect, it } from 'vitest';
import { newCard } from './cards';
import { LEARNED_PER_LEARNING, PAUSES_PER_BOOK, WARM_UP_PAUSES } from './constants';
import type { planPauses, Pause } from './pauses';
import { ALL_WORDS, simulate } from './simulate';

// The climb simulation (plan D7), on stand-in words (simBooks.ts). No pace is a target: the test holds that the climb never
// deadlocks, and pins today's session count so a change to it is seen. On the literal PDR 4.5 rule a word climbs to step 1
// and is never paused again.
const LONG = 300;
/** The session at which every word is learned; 0 when some word still is not after `LONG`. */
const sessionsToLearnAll = (booksPerSession: number) => simulate(LONG, null, booksPerSession).learned.indexOf(ALL_WORDS.length) + 1;

/**
 * PDR 4.5 read literally, kept here to show what the plan's D7 rule is for: a learning pause needs 4 learned pauses before
 * it, with no floor of 1 a book, and a step-0 word is used only in the warm-up and while nothing is learned.
 */
const literal: typeof planPauses = (pages, cards, sessionPauses = 0) => {
  const card = (w: string) => cards[w] ?? newCard(w, 0);
  const anyLearned = Object.values(cards).some((c) => c.learned);
  const out: Pause[] = [];
  let learnedRun = 0;
  pages.forEach((page, p) => {
    if (out.length >= PAUSES_PER_BOOK) return;
    const warm = sessionPauses + out.length < WARM_UP_PAUSES;
    const token = page.tokens.findIndex((t) => {
      if (!t.pausable || !t.wordId) return false;
      const c = card(t.wordId);
      if (c.learned) return true;
      if (!anyLearned && c.ladderStep === 0) return true;
      return !warm && learnedRun >= LEARNED_PER_LEARNING;
    });
    if (token < 0) return;
    const wordId = page.tokens[token]!.wordId!;
    learnedRun = card(wordId).learned ? learnedRun + 1 : 0;
    out.push({ page: p, token, wordId });
  });
  return out;
};

describe('the climb', () => {
  it('learns 0 words in 300 sessions on the literal PDR 4:1, which has no floor of 1 learning pause a book', () => {
    for (const books of [1, 2, 3]) {
      const r = simulate(LONG, null, books, literal);
      expect([r.learned.at(-1), Math.max(...Object.values(r.steps))], `${books} book(s)`).toEqual([0, 1]);
    }
  });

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
