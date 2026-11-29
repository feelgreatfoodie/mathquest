import { BOOKS } from './simBooks';
import { newCard, type ReadingCard } from './cards';
import { applyPause, type SessionMark } from './ladder';
import { planPauses } from './pauses';

export const ALL_WORDS = [...new Set(Object.values(BOOKS).flat().flatMap((p) => p.tokens.map((t) => t.wordId!)))].sort();

export interface Climb {
  /** Words learned after each session. */
  learned: number[];
  /** The highest step each word reached, at the end. */
  steps: Record<string, number>;
  pauses: number;
  /** The pauses the reader got right at the first tap. */
  firstTries: number;
}

/** `perfect` is right at the first tap every time. `guesser` is right at the first tap 1 time in 3, else after "Try again". */
export type Reader = 'perfect' | 'guesser';

/** A small seeded random (mulberry32), so a guesser is the same child on every run. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One session per simulated day (ISO ruling), `perDay` books in it, books in turn. */
export function simulate(sessions: number, reader: Reader, perDay: number, plan: typeof planPauses = planPauses, seed = 1): Climb {
  const random = seeded(seed);
  const cards: Record<string, ReadingCard> = {};
  const books = Object.values(BOOKS);
  const learned: number[] = [];
  let pauses = 0;
  let firstTries = 0;
  for (let s = 0; s < sessions; s++) {
    const now = new Date(2026, 0, 1 + s, 17).getTime();
    const marks: Record<string, SessionMark | undefined> = {};
    let made = 0;
    const today = Array.from({ length: perDay }, (_, i) => books[(s * perDay + i) % books.length]!);
    for (const book of today) for (const p of plan(book, cards, made)) {
      made++;
      const card = cards[p.wordId] ?? newCard(p.wordId, now);
      const first = reader === 'perfect' || random() < 1 / 3;
      if (first) firstTries++;
      const r = applyPause(card, { outcome: first ? 'firstTry' : 'afterTryAgain', unpromptedError: !first }, marks[p.wordId], now + pauses);
      cards[p.wordId] = r.card;
      marks[p.wordId] = r.mark;
      pauses++;
    }
    learned.push(Object.values(cards).filter((c) => c.learned).length);
  }
  return { learned, steps: Object.fromEntries(ALL_WORDS.map((w) => [w, cards[w]?.ladderStep ?? 0])), pauses, firstTries };
}
