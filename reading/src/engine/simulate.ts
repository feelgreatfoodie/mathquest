import { BOOKS } from './simBooks';
import { newCard, type ReadingCard } from './cards';
import { STEP_WAITS_MS } from './constants';
import { applyPause, type SessionMark } from './ladder';
import { planPauses } from './pauses';

export const ALL_WORDS = [...new Set(Object.values(BOOKS).flat().flatMap((p) => p.tokens.map((t) => t.wordId!)))].sort();

export interface Climb {
  /** Words learned after each session. */
  learned: number[];
  /** The highest step each word reached, at the end. */
  steps: Record<string, number>;
  pauses: number;
}

/**
 * One session per simulated day (ISO ruling), `perDay` books in it, books in turn. `tapMs` is how long the child takes to tap
 * the right picture: with null he taps at step time, always in time. A tap after the step's wait is after help. At step 0 the
 * narrator speaks first, so a right tap is a first try.
 */
export function simulate(sessions: number, tapMs: number | null, perDay: number, plan: typeof planPauses = planPauses): Climb {
  const cards: Record<string, ReadingCard> = {};
  const books = Object.values(BOOKS);
  const learned: number[] = [];
  let pauses = 0;
  for (let s = 0; s < sessions; s++) {
    const now = new Date(2026, 0, 1 + s, 17).getTime();
    const marks: Record<string, SessionMark | undefined> = {};
    let made = 0;
    const today = Array.from({ length: perDay }, (_, i) => books[(s * perDay + i) % books.length]!);
    for (const book of today) for (const p of plan(book, cards, made)) {
      made++;
      const card = cards[p.wordId] ?? newCard(p.wordId, now);
      const inTime = tapMs === null || card.ladderStep === 0 || tapMs <= STEP_WAITS_MS[card.ladderStep];
      // A late tap is still right and is the first one: it came after the narrator's line.
      const r = applyPause(card, { outcome: inTime ? 'firstTry' : 'afterHelp', unpromptedError: false, helpedFirstTap: !inTime }, marks[p.wordId], now + pauses);
      cards[p.wordId] = r.card;
      marks[p.wordId] = r.mark;
      pauses++;
    }
    learned.push(Object.values(cards).filter((c) => c.learned).length);
  }
  return { learned, steps: Object.fromEntries(ALL_WORDS.map((w) => [w, cards[w]?.ladderStep ?? 0])), pauses };
}
