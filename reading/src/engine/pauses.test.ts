import { describe, expect, it } from 'vitest';
import { newCard, type ReadingCard } from './cards';
import { planPauses, type PausePage } from './pauses';

// Which words a book pauses on (PDR 4.5, plan D7, ISO values for ties). Every page here has the words named for it.
const pages = (...list: string[]): PausePage[] => list.map((s) => ({ tokens: s.split(' ').filter(Boolean).map((w) => ({ wordId: w, pausable: true })) }));
const card = (wordId: string, over: { step?: number; s?: number; learned?: boolean; paused?: boolean } = {}): ReadingCard => {
  const c = newCard(wordId, 0);
  return {
    ...c,
    ladderStep: (over.step ?? (over.learned ? 4 : 0)) as ReadingCard['ladderStep'],
    learned: over.learned ?? false,
    fsrs: { ...c.fsrs, stability: over.s ?? 0 },
    stats: { ...c.stats, pauses: over.paused === false ? 0 : 1 },
  };
};
const deck = (...cards: ReadingCard[]) => Object.fromEntries(cards.map((c) => [c.wordId, c]));
const words = (p: ReturnType<typeof planPauses>) => p.map((x) => x.wordId);

describe('limits', () => {
  const many = pages('a', 'b', 'c', 'd', 'e', 'f', 'g');
  const known = deck(...['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((w) => card(w, { s: 1 })));

  it('pauses at most 5 times a book and once a page, in page order', () => {
    const plan = planPauses(many, known);
    expect(plan).toHaveLength(5);
    expect(plan.map((p) => p.page)).toEqual([...plan.map((p) => p.page)].sort((x, y) => x - y));
    expect(new Set(plan.map((p) => p.page)).size).toBe(5);
    expect(planPauses(pages('a b c'), known)).toHaveLength(1);
  });

  it('pauses only on a pausable token with a word', () => {
    const book: PausePage[] = [{ tokens: [{}, { wordId: 'a' }, { pausable: true }, { wordId: 'b', pausable: true }] }];
    expect(planPauses(book, known)).toEqual([{ page: 0, token: 3, wordId: 'b' }]);
  });

  it('breaks a tie by stability, then step, then word id, and the higher word on a page wins', () => {
    const one = pages('c b a');
    expect(words(planPauses(one, deck(card('a', { s: 1 }), card('b', { s: 2 }), card('c', { s: 1 }))))).toEqual(['b']);
    expect(words(planPauses(one, deck(card('a'), card('b'), card('c', { step: 2 }))))).toEqual(['c']);
    expect(words(planPauses(one, deck(card('a'), card('b'), card('c'))))).toEqual(['a']);
  });
});

describe('until 4 words are learned', () => {
  it('starts a new reader with one pause, on one new word', () => {
    expect(words(planPauses(pages('a', 'b', 'c', 'd', 'e', 'f'), {}))).toHaveLength(1);
  });

  it('fills the warm-up and the other slots with words paused before, ranked by step then stability', () => {
    const cards = deck(card('lo', { step: 1, s: 9 }), card('hi', { step: 3, s: 1 }), card('mid', { step: 2, s: 5 }), card('mid2', { step: 2, s: 2 }));
    const plan = planPauses(pages('lo hi', 'mid mid2', 'new', 'lo', 'mid2 lo'), cards);
    // Page 1 takes the higher step over the higher stability, page 2 the higher stability at one step.
    expect(words(plan)).toEqual(['hi', 'mid', 'new', 'lo', 'mid2']);
  });

  it('introduces at most 1 never-paused word a book, after the warm-up and before the last pause', () => {
    const cards = deck(card('a', { s: 3 }), card('b', { s: 2 }), card('c', { s: 1 }));
    const plan = planPauses(pages('a', 'b', 'x', 'y', 'c', 'z'), cards);
    const fresh = words(plan).filter((w) => !cards[w]);
    expect(fresh).toHaveLength(1);
    expect(plan.slice(0, 2).every((p) => cards[p.wordId])).toBe(true);
    expect(cards[plan.at(-1)!.wordId]).toBeDefined();
  });

  it('gives fewer pauses rather than a second new word', () => {
    expect(planPauses(pages('x', 'y', 'z'), deck(card('a')))).toHaveLength(1);
    expect(planPauses(pages('a', 'y', 'z'), deck(card('a')))).toHaveLength(2);
  });

  it('ends on the most stable word left after the warm-up', () => {
    const cards = deck(card('a', { s: 9 }), card('b', { s: 8 }), card('c', { s: 1 }), card('d', { s: 2 }), card('e', { s: 3 }), card('f', { s: 7 }));
    const plan = words(planPauses(pages('a', 'b', 'c', 'd', 'e', 'f'), cards));
    expect(plan).toEqual(['a', 'b', 'd', 'e', 'f']);
  });

  it('pauses a new word that only sits on page 1, once no other new word has a place', () => {
    const cards = deck(card('a'), card('b'), card('c'));
    expect(words(planPauses(pages('new', 'a', 'b', 'c'), cards))).toEqual(['new', 'a', 'b', 'c']);
    // With another new word that can wait for the warm-up, that one goes first.
    expect(words(planPauses(pages('new', 'a', 'b', 'z', 'c'), cards))).toEqual(['a', 'b', 'z', 'c']);
  });

  it('has no warm-up left later in the session', () => {
    const cards = deck(card('a'), card('b'));
    expect(words(planPauses(pages('new', 'a', 'b'), cards, 2))).toEqual(['new', 'a', 'b']);
  });
});

describe('with 4 words learned', () => {
  const learned = [card('a', { learned: true, s: 40 }), card('b', { learned: true, s: 30 }), card('c', { learned: true, s: 10 }), card('d', { learned: true, s: 20 })];

  it('warms up on learned words and has 4 learned for each learning word', () => {
    const cards = deck(...learned, card('l1', { step: 2, s: 99 }), card('l2', { step: 1, s: 5 }));
    const plan = words(planPauses(pages('a', 'b', 'l1 l2', 'c', 'l2', 'd'), cards));
    expect(plan).toEqual(['a', 'b', 'l1', 'c', 'd']);
  });

  it('keeps 1 learning word a book even when no learned word is in it', () => {
    const cards = deck(...learned, card('x', { step: 2, s: 5 }), card('y', { step: 1, s: 1 }));
    expect(words(planPauses(pages('x', 'y', 'new'), cards))).toEqual(['x']);
  });

  it('counts a never-paused word as the learning word, and a word paused before is no longer known', () => {
    const cards = deck(...learned, card('p', { step: 2, s: 5 }));
    const plan = words(planPauses(pages('a', 'b', 'new', 'p', 'c'), cards));
    expect(plan.filter((w) => w === 'p' || w === 'new')).toHaveLength(1);
  });

  it('ends on the most stable word left', () => {
    const cards = deck(...learned, card('e', { learned: true, s: 25 }), card('f', { learned: true, s: 35 }));
    expect(words(planPauses(pages('a', 'b', 'c', 'd', 'e', 'f'), cards)).at(-1)).toBe('f');
  });
});
