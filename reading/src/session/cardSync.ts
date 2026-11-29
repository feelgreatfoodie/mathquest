import { newCard, type ReadingCard } from '../engine/cards';
import { applyPause, type PauseResult, type SessionMark } from '../engine/ladder';
import type { ReadingCards, ReadingRepo } from '../data/readingRepo';

// The session's cards and their writes (addendum N1). The rules refuse a card whose counters are below the stored ones (a
// second device got further), so the outcomes not yet confirmed are kept per word and applied to the server's card. Each
// outcome has an id and leaves the list by that id. One write per word is in flight at a time: a later write queued behind
// a refused one could be accepted over the other device's counts.
//
// Three limits, all accepted:
// (a) Offline, only the first outcome of a word is queued in Firestore. The 2nd and later ones of that word live in memory.
//     An app closed offline loses them from the card; the session events keep them.
// (b) A device whose counters are 0 or 1 pauses ahead of the server's is not refused, so its whole card overwrites.
// (c) Two refused merges of one word in a row stop that word's card until the app restarts. The session events keep its outcomes.

const RETRIES = 2;

interface Outcome {
  id: number;
  result: PauseResult;
  at: number;
  /** The session it happened in: a mark does not carry into the next one. */
  session: number;
  /** The word's mark after it. */
  mark: SessionMark | undefined;
}

export function createCardSync(repo: Pick<ReadingRepo, 'saveCard' | 'updateCard'>, kidId: string, cards: ReadingCards) {
  const unconfirmed = new Map<string, Outcome[]>();
  const marks = new Map<string, SessionMark | undefined>();
  /** The last confirmed outcome: a merge starts from its mark. */
  const confirmed = new Map<string, Outcome>();
  /** Refused merges in a row, per word. A dropped connection is not counted. */
  const refusals = new Map<string, number>();
  const queue = new Map<string, Promise<void>>();
  /** Words whose card here is behind the server's. It is not written whole again until it is merged. */
  const behind = new Set<string>();
  let session = 0;
  let ids = 0;

  const pending = (wordId: string) => unconfirmed.get(wordId) ?? [];

  const confirm = (wordId: string, done: Outcome[]) => {
    const gone = new Set(done.map((o) => o.id));
    unconfirmed.set(wordId, pending(wordId).filter((o) => !gone.has(o.id)));
    const last = done.at(-1);
    if (last) confirmed.set(wordId, last);
  };

  /** The outcomes, in order, on top of a card that does not have them. `from` is the outcome before them. */
  const replay = (card: ReadingCard, outcomes: Outcome[], from: Outcome | undefined) => {
    let last = from;
    const marked: Outcome[] = [];
    for (const o of outcomes) {
      const climbed = applyPause(card, o.result, last?.session === o.session ? last.mark : undefined, o.at);
      card = climbed.card;
      last = { ...o, mark: climbed.mark };
      marked.push(last);
    }
    return { card, marked, last };
  };

  const merge = async (wordId: string): Promise<void> => {
    const refused = refusals.get(wordId) ?? 0;
    if (refused >= RETRIES) {
      console.warn(`reading: the card ${wordId} was not saved`);
      return;
    }
    const taken = pending(wordId);
    let applied: ReturnType<typeof replay> | undefined;
    try {
      const written = await repo.updateCard(kidId, wordId, (server) => {
        applied = replay(server ?? newCard(wordId, taken[0]?.at ?? 0), taken, confirmed.get(wordId));
        return applied.card;
      });
      confirm(wordId, applied!.marked);
      behind.delete(wordId);
      refusals.delete(wordId);
      // Outcomes recorded while the merge ran go on top of it.
      const rest = replay(written, pending(wordId), applied!.last);
      cards[wordId] = rest.card;
      unconfirmed.set(wordId, rest.marked);
      marks.set(wordId, rest.last?.session === session ? rest.last.mark : undefined);
    } catch (e) {
      // The word stays in `behind`, so its next record merges again.
      const code = (e as { code?: string }).code;
      if (code === 'permission-denied') refusals.set(wordId, refused + 1);
      console.warn(`reading: the card ${wordId} was not merged`, code ?? '');
    }
  };

  const push = async (wordId: string): Promise<void> => {
    if (behind.has(wordId)) return merge(wordId);
    const sent = pending(wordId);
    if (!sent.length) return;
    try {
      await repo.saveCard(kidId, cards[wordId]!);
      confirm(wordId, sent);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== 'permission-denied') {
        console.warn(`reading: the card ${wordId} was not saved`, code ?? '');
        return;
      }
      behind.add(wordId);
      await merge(wordId);
    }
  };

  return {
    cards,
    /** Applies one pause to the word's card and writes it. Offline the write waits for the server: do not await it then. */
    record(wordId: string, result: PauseResult, at: number): Promise<void> {
      const climbed = applyPause(cards[wordId] ?? newCard(wordId, at), result, marks.get(wordId), at);
      cards[wordId] = climbed.card;
      marks.set(wordId, climbed.mark);
      unconfirmed.set(wordId, [...pending(wordId), { id: ++ids, result, at, session, mark: climbed.mark }]);
      const last = queue.get(wordId);
      // With nothing in flight the write goes out now, so a closed app still has it queued.
      const next = last ? last.then(() => push(wordId)) : push(wordId);
      queue.set(wordId, next);
      void next.finally(() => {
        if (queue.get(wordId) === next) queue.delete(wordId);
      });
      return next;
    },
    /** A new session: what the last one did to each word's count is settled. */
    newSession(): void {
      session++;
      marks.clear();
    },
  };
}
