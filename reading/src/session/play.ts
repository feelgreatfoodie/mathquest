import { createAwardQueue, type DenialHooks } from '../data/awardQueue';
import type { Award } from '../data/pay';
import type { ReadingRepo } from '../data/readingRepo';
import type { Book } from '../content/books';
import type { PauseResult } from '../engine/ladder';
import { chestBase, tapBase } from '../engine/gems';
import { planPauses, type Pause } from '../engine/pauses';
import { addEvent, needsNewSession, type ReadingSession } from '../engine/session';
import type { LadderStep } from '../engine/constants';
import { createCardSync } from './cardSync';

// One app open of one kid: the cards, the session doc and the gems. Every write goes out without waiting for the server,
// so an offline iPad reads on.

export interface PlayOptions extends DenialHooks {
  now?: () => number;
  random?: () => number;
}

const quietly = (p: Promise<unknown>) => void p.catch((e: { code?: string }) => console.warn('reading: a write is waiting', e.code ?? ''));

export async function createPlay(repo: ReadingRepo, kidId: string, opts: PlayOptions = {}) {
  const now = opts.now ?? Date.now;
  const cards = await repo.loadCards(kidId).catch(() => ({}));
  const sync = createCardSync(repo, kidId, cards);
  const queue = createAwardQueue(repo, localStorage, opts);
  let session: ReadingSession | null = null;
  let startedAt = now();
  let hiddenAt: number | null = null;
  let sessionPauses = 0;

  const roll = () => {
    if (!needsNewSession(startedAt, now(), hiddenAt)) return;
    session = null;
    startedAt = now();
    sessionPauses = 0;
    hiddenAt = null;
    sync.newSession();
  };

  /** Queues an award and pays what it can. Returns what the server added now: 0 while it waits. */
  const award = (a: Award): Promise<number> => {
    queue.add(kidId, a);
    return queue.flush(kidId);
  };

  return {
    stepOf: (wordId: string): LadderStep => cards[wordId as keyof typeof cards] ? (cards as Record<string, { ladderStep: LadderStep }>)[wordId]!.ladderStep : 0,
    plan(book: Book): Pause[] {
      roll();
      return planPauses(book.pages, cards, sessionPauses);
    },
    async pause(bookId: string, wordId: string, result: PauseResult, promptToTapMs: number | null): Promise<number> {
      roll();
      const ladderStep = this.stepOf(wordId);
      const at = now();
      sessionPauses++;
      quietly(sync.record(wordId, result, at));
      const gems = tapBase(result.outcome);
      // The event holds the gems of the table; the day's cap is applied when the award is paid.
      session = addEvent(session, { ts: at, bookId, wordId, ladderStep, promptToTapMs: result.outcome === 'noTap' ? null : promptToTapMs, outcome: result.outcome, gems }, () => crypto.randomUUID());
      quietly(repo.appendEvents(kidId, session));
      return award({ id: crypto.randomUUID(), kind: 'tap', base: gems });
    },
    /** The chest of a finished book. Returns what was added now. */
    finish(bookId: string): Promise<number> {
      return award({ id: crypto.randomUUID(), kind: 'chest', base: chestBase(opts.random), bookId });
    },
    flush: () => queue.flush(kidId),
    waiting: () => queue.waiting(kidId),
    hidden: () => void (hiddenAt = now()),
    shown: roll,
  };
}
export type Play = Awaited<ReturnType<typeof createPlay>>;
