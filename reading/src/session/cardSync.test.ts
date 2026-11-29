import { describe, expect, it } from 'vitest';
import { newCard, type ReadingCard } from '../engine/cards';
import type { PauseResult } from '../engine/ladder';
import { createCardSync } from './cardSync';

// Card writes with a server that answers when the test says so. Made-up ids.

const FIRST: PauseResult = { outcome: 'firstTry', unpromptedError: false };
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

function server() {
  let stored: ReadingCard | null = null;
  let hold = true;
  const writes: { card: ReadingCard; ok: () => void; deny: () => void }[] = [];
  const repo = {
    saveCard: (_kid: string, card: ReadingCard) =>
      new Promise<void>((ok, no) => {
        const copy = structuredClone(card);
        const accept = () => {
          stored = copy;
          ok();
        };
        if (!hold) return accept();
        writes.push({ card: copy, ok: accept, deny: () => no(Object.assign(new Error('denied'), { code: 'permission-denied' })) });
      }),
    getCardFromServer: async () => structuredClone(stored),
    updateCard: async (_kid: string, _word: string, change: (c: ReadingCard | null) => ReadingCard) => (stored = change(structuredClone(stored))),
  };
  return {
    repo,
    stored: () => stored!,
    ok: async () => {
      writes.shift()!.ok();
      await settle();
    },
    deny: async () => {
      writes.shift()!.deny();
      await settle();
    },
    release: () => void (hold = false),
  };
}

describe('card writes', () => {
  it('keeps an outcome recorded after an earlier write was confirmed (F3)', async () => {
    const s = server();
    const sync = createCardSync(s.repo, 'kid', {});
    void sync.record('w-hop', FIRST, 1);
    void sync.record('w-hop', FIRST, 2);
    await settle();
    await s.ok();
    void sync.record('w-hop', FIRST, 3);
    await settle();
    await s.ok();
    s.release();
    await s.deny();
    expect(s.stored().stats.pauses).toBe(3);
  });

  it('counts a word’s clean session once when the write is recovered (F4)', async () => {
    const s = server();
    const sync = createCardSync(s.repo, 'kid', { 'w-hop': { ...newCard('w-hop', 0), ladderStep: 1 } });
    void sync.record('w-hop', FIRST, 1);
    await settle();
    await s.ok();
    expect(s.stored().cleanSessionsAtStep).toBe(1);
    void sync.record('w-hop', FIRST, 2);
    await settle();
    s.release();
    await s.deny();
    expect([s.stored().stats.pauses, s.stored().ladderStep, s.stored().cleanSessionsAtStep]).toEqual([2, 1, 1]);
  });
});
