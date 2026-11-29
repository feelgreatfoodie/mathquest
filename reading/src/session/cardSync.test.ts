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

describe('the merge limit counts refusals only (G3)', () => {
  /** A server that refuses every whole-card write, so each record goes through a merge. */
  function refusing() {
    let stored: ReadingCard | null = null;
    let fail: string | null = null;
    const repo = {
      saveCard: async () => {
        throw Object.assign(new Error('denied'), { code: 'permission-denied' });
      },
      updateCard: async (_kid: string, _word: string, change: (c: ReadingCard | null) => ReadingCard) => {
        if (fail) throw Object.assign(new Error(fail), { code: fail });
        return (stored = change(structuredClone(stored)));
      },
    };
    return { repo, stored: () => stored, fail: (code: string | null) => void (fail = code) };
  }

  it('two successful merges leave the third outcome a merge', async () => {
    const s = refusing();
    const sync = createCardSync(s.repo, 'kid', {});
    for (const at of [1, 2, 3]) await sync.record('w-hop', FIRST, at);
    expect(s.stored()!.stats.pauses).toBe(3);
  });

  it('two dropped connections lose nothing: the next record merges all three', async () => {
    const s = refusing();
    const sync = createCardSync(s.repo, 'kid', {});
    s.fail('unavailable');
    await sync.record('w-hop', FIRST, 1);
    await sync.record('w-hop', FIRST, 2);
    s.fail(null);
    await sync.record('w-hop', FIRST, 3);
    expect(s.stored()!.stats.pauses).toBe(3);
  });

  it('two refused merges in a row stop the tries (N1)', async () => {
    const s = refusing();
    const sync = createCardSync(s.repo, 'kid', {});
    s.fail('permission-denied');
    await sync.record('w-hop', FIRST, 1);
    await sync.record('w-hop', FIRST, 2);
    s.fail(null);
    await sync.record('w-hop', FIRST, 3);
    expect(s.stored()).toBeNull();
  });
});
