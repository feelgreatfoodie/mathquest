import { newCard } from '../engine/cards';
import { applyPause, type PauseResult, type SessionMark } from '../engine/ladder';
import type { ReadingCards, ReadingRepo } from '../data/readingRepo';

// The session's cards and their writes (addendum N1). The rules refuse a card whose counters are below the stored ones (a
// second device got further), so the outcomes not yet confirmed are kept per word and applied to the server's card.

const RETRIES = 2;

interface Outcome {
  result: PauseResult;
  at: number;
}

export function createCardSync(repo: Pick<ReadingRepo, 'saveCard' | 'getCardFromServer'>, kidId: string, cards: ReadingCards) {
  const unconfirmed = new Map<string, Outcome[]>();
  const marks = new Map<string, SessionMark | undefined>();
  const tries = new Map<string, number>();

  const confirm = (wordId: string, count: number) => unconfirmed.set(wordId, (unconfirmed.get(wordId) ?? []).slice(count));

  const recover = async (wordId: string): Promise<void> => {
    const attempt = tries.get(wordId) ?? 0;
    if (attempt >= RETRIES) {
      console.warn(`reading: the card ${wordId} was not saved`);
      return;
    }
    tries.set(wordId, attempt + 1);
    try {
      const pending = unconfirmed.get(wordId) ?? [];
      let card = (await repo.getCardFromServer(kidId, wordId)) ?? newCard(wordId, pending[0]?.at ?? 0);
      let mark: SessionMark | undefined;
      for (const o of pending) ({ card, mark } = applyPause(card, o.result, mark, o.at));
      cards[wordId] = card;
      marks.set(wordId, mark);
      await save(wordId, pending.length);
    } catch (e) {
      console.warn(`reading: the card ${wordId} was not read`, (e as { code?: string }).code ?? '');
    }
  };

  const save = (wordId: string, count: number): Promise<void> =>
    repo.saveCard(kidId, cards[wordId]!).then(
      () => void confirm(wordId, count),
      (e: { code?: string }) => {
        if (e.code === 'permission-denied') return recover(wordId);
        console.warn(`reading: the card ${wordId} was not saved`, e.code ?? '');
        return undefined;
      },
    );

  return {
    cards,
    /** Applies one pause to the word's card and writes it. Offline the write waits for the server: do not await it then. */
    record(wordId: string, result: PauseResult, at: number): Promise<void> {
      const climbed = applyPause(cards[wordId] ?? newCard(wordId, at), result, marks.get(wordId), at);
      cards[wordId] = climbed.card;
      marks.set(wordId, climbed.mark);
      const pending = [...(unconfirmed.get(wordId) ?? []), { result, at }];
      unconfirmed.set(wordId, pending);
      return save(wordId, pending.length);
    },
    /** A new session: what the last one did to each word's count is settled. */
    newSession(): void {
      marks.clear();
    },
  };
}
