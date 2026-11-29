import type { ReadingCard } from './cards';
import { BOOTSTRAP_LEARNED, LEARNED_PER_LEARNING, LEARNING_PAUSES_PER_BOOK, NEW_WORDS_PER_BOOK, PAUSES_PER_BOOK, WARM_UP_PAUSES } from './constants';

// Which words a book pauses on (PDR 4.5 as overridden by plan D7). At most 1 pause a page and 5 a book.
//
// Words are "known" or "new". Until 4 words are learned, a word paused before is known and only a never-paused word is new.
// From then on, known means learned and every other word is a learning word. In both modes a book has 1 new or learning
// pause (the numbers are in constants.ts), which leaves the other 4 to known words. Known words open the session (its first
// 2 pauses) and end the book. A book with too few candidates gets fewer pauses.

export interface PauseToken {
  wordId?: string;
  pausable?: boolean;
}
export interface PausePage {
  tokens: readonly PauseToken[];
}
export interface Pause {
  page: number;
  token: number;
  wordId: string;
}
export type Cards = Readonly<Record<string, ReadingCard>>;

const stability = (c: ReadingCard | undefined) => c?.fsrs.stability ?? 0;
const step = (c: ReadingCard | undefined) => c?.ladderStep ?? 0;
const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The words in rank order, best first. */
function ranked(words: string[], cards: Cards, stepFirst: boolean): string[] {
  return [...words].sort((a, b) => {
    const s = stability(cards[b]) - stability(cards[a]);
    const l = step(cards[b]) - step(cards[a]);
    return (stepFirst ? l || s : s || l) || byId(a, b);
  });
}

/** Compares two score lists: the first difference decides, higher wins. */
function better(a: number[], b: number[]): boolean {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? -Infinity) - (b[i] ?? -Infinity);
    if (d) return d > 0;
  }
  return false;
}

/**
 * The pauses of one reading of a book, in page order. `sessionPauses` is how many pauses this session has already made, so
 * a second book of a session has no warm-up.
 */
export function planPauses(pages: readonly PausePage[], cards: Cards, sessionPauses = 0): Pause[] {
  const bootstrap = Object.values(cards).filter((c) => c.learned).length < BOOTSTRAP_LEARNED;
  const isKnown = (w: string) => (bootstrap ? Boolean(cards[w]?.learned) || (cards[w]?.stats.pauses ?? 0) > 0 : Boolean(cards[w]?.learned));

  const options: Pause[][] = pages.map((page, p) =>
    page.tokens.flatMap((t, i) => (t.pausable && t.wordId ? [{ page: p, token: i, wordId: t.wordId }] : [])),
  );
  const words = [...new Set(options.flat().map((o) => o.wordId))];
  const knownRank = ranked(words.filter(isKnown), cards, bootstrap);
  const newRank = ranked(words.filter((w) => !isKnown(w)), cards, false);
  const warmUp = Math.max(0, WARM_UP_PAUSES - sessionPauses);

  const allowed = bootstrap ? NEW_WORDS_PER_BOOK : Math.max(LEARNING_PAUSES_PER_BOOK, Math.floor(PAUSES_PER_BOOK / (LEARNED_PER_LEARNING + 1)));

  // The best plan holding each word of `fresh` exactly once and no other new word. `strict`: no new word in the warm-up and
  // the book does not end on one. Otherwise those two come as close as the pages allow.
  const best = (fresh: string[], strict: boolean): Pause[] | null => {
    // Each page's best known word, and the new words where they sit.
    const choices = options.map((o) => {
      const known = o.filter((x) => isKnown(x.wordId)).sort((a, b) => knownRank.indexOf(a.wordId) - knownRank.indexOf(b.wordId))[0];
      return [known, ...o.filter((x) => fresh.includes(x.wordId))].filter((x): x is Pause => Boolean(x));
    });
    let found: Pause[] | null = null;
    let score: number[] = [];
    const walk = (page: number, plan: Pause[]) => {
      if (page === choices.length) {
        const at = plan.findIndex((x) => fresh.includes(x.wordId));
        if (plan.filter((x) => fresh.includes(x.wordId)).length !== fresh.length) return;
        const last = plan.length - 1;
        const before = at < 0 ? warmUp : Math.min(at, warmUp);
        const endsKnown = last < 0 || !fresh.includes(plan[last]!.wordId);
        if (strict && (before < warmUp || !endsKnown) && fresh.length) return;
        // More pauses first; then the most stable known words in the warm-up, and the next one last.
        const rank = (x: Pause | undefined) => (!x || fresh.includes(x.wordId) ? -knownRank.length : -knownRank.indexOf(x.wordId));
        const next = [
          plan.length,
          before,
          Number(endsKnown),
          ...Array.from({ length: warmUp }, (_, i) => rank(plan[i])),
          rank(plan[last]),
          plan.reduce((sum, x) => sum + rank(x), 0),
        ];
        if (!found || better(next, score)) {
          found = plan;
          score = next;
        }
        return;
      }
      walk(page + 1, plan);
      if (plan.length === PAUSES_PER_BOOK) return;
      for (const x of choices[page]!) {
        if (fresh.includes(x.wordId) && plan.some((y) => y.wordId === x.wordId)) continue;
        walk(page + 1, [...plan, x]);
      }
    };
    walk(0, []);
    return found;
  };

  /** The new words in rank order, as many as are allowed and have a place. */
  const pick = (strict: boolean): string[] => {
    const chosen: string[] = [];
    for (const w of newRank) if (chosen.length < allowed && best([...chosen, w], strict)) chosen.push(w);
    return chosen;
  };

  // Relaxed only when no new word has a place after the warm-up and before a known word (few known words, or it only sits
  // on an early page): without this a word on page 1 would never be paused.
  const strict = pick(true);
  return (strict.length ? best(strict, true) : best(pick(false), false)) ?? [];
}
