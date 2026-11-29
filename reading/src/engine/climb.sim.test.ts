import { describe, expect, it } from 'vitest';
import { newCard } from './cards';
import { LEARNED_PER_LEARNING, PAUSES_PER_BOOK, WARM_UP_PAUSES } from './constants';
import type { planPauses, Pause } from './pauses';
import { ALL_WORDS, simulate, type Reader } from './simulate';

// The climb simulation (plan D7), on stand-in words (simBooks.ts). No pace is a target: the test holds that the climb never
// deadlocks, and pins today's session count so a change to it is seen. On the literal PDR 4.5 rule a word climbs to step 1
// and is never paused again.
const LONG = 300;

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
      const r = simulate(LONG, 'perfect', books, literal);
      expect([r.learned.at(-1), Math.max(...Object.values(r.steps))], `${books} book(s)`).toEqual([0, 1]);
    }
  });

  it('never deadlocks for a reader who is right first time, 1 book a session', () => {
    const r = simulate(LONG, 'perfect', 1);
    expect({ learned: r.learned.at(-1), steps: r.steps }).toEqual({ learned: ALL_WORDS.length, steps: Object.fromEntries(ALL_WORDS.map((w) => [w, 4])) });
  });

  const marks = (reader: Reader, books: number) => [4, 9, ALL_WORDS.length].map((n) => simulate(LONG, reader, books).learned.findIndex((x) => x >= n) + 1);

  it('reaches 4, 9 and all 17 stand-in words at pinned sessions (regression values)', () => {
    expect(ALL_WORDS.length).toBe(17);
    expect([1, 2, 3].map((books) => marks('perfect', books))).toEqual([[29, 47, 180], [15, 25, 89], [10, 15, 58]]);
  });

  it('a guesser who is right first 1 time in 3 is the same child every run', () => {
    const a = simulate(LONG, 'guesser', 1);
    expect(simulate(LONG, 'guesser', 1)).toEqual(a);
    expect(a.firstTries / a.pauses).toBeGreaterThan(0.25);
    expect(a.firstTries / a.pauses).toBeLessThan(0.42);
  });

  it('reports the table for a perfect reader and a guesser', () => {
    for (const reader of ['perfect', 'guesser'] as const) {
      for (const books of [1, 2, 3]) {
        const r = simulate(LONG, reader, books);
        console.log(`TABLE ${reader} | ${books} | ${marks(reader, books).map((s) => s || 'never').join(' | ')} | ${r.learned.at(-1)} | ${Math.max(...Object.values(r.steps))}`);
      }
    }
  });
});
