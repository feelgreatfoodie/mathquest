import { describe, expect, it } from 'vitest';
import { BOOKS } from '../content/books';
import { newCard, type ReadingCard } from './cards';
import { applyPause, type SessionMark } from './ladder';
import { planPauses } from './pauses';

// The 10 real books in turn, one a session, for a reader who is right at the first tap.
describe('the climb on the real books', () => {
  it('pauses every stop word at least once in 60 sessions, and every book at least once', () => {
    const cards: Record<string, ReadingCard> = {};
    const paused = new Set<string>();
    const books = new Set<string>();
    for (let s = 0; s < 60; s++) {
      const book = BOOKS[s % BOOKS.length]!;
      const now = new Date(2026, 0, 1 + s, 17).getTime();
      const marks: Record<string, SessionMark | undefined> = {};
      for (const [i, p] of planPauses(book.pages, cards).entries()) {
        const r = applyPause(cards[p.wordId] ?? newCard(p.wordId, now), { outcome: 'firstTry', unpromptedError: false }, marks[p.wordId], now + i);
        cards[p.wordId] = r.card;
        marks[p.wordId] = r.mark;
        paused.add(p.wordId);
        books.add(book.id);
      }
    }
    const stops = new Set(BOOKS.flatMap((b) => b.pages.flatMap((p) => p.tokens.filter((t) => t.pausable).map((t) => t.wordId!))));
    expect([...stops].filter((w) => !paused.has(w))).toEqual([]);
    expect(books.size).toBe(10);
  });
});
