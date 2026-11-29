// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalReadingRepo } from '../data/readingRepo';
import { BOOKS } from '../content/books';
import { createPlay } from './play';

beforeEach(() => localStorage.clear());
const KID = 'kid-kip';

describe('a reading session', () => {
  it('pays a first try 2 gems, saves the card and the event, and pays a chest for the finished book', async () => {
    let now = new Date(2026, 0, 5, 12).getTime();
    const repo = new LocalReadingRepo(localStorage, () => now);
    const play = await createPlay(repo, KID, { now: () => now, random: () => 0 });
    const [first] = play.plan(BOOKS[0]!);
    expect(await play.pause(BOOKS[0]!.id, first!.wordId, { outcome: 'firstTry', unpromptedError: false }, 800)).toBe(2);
    expect((await repo.loadCards(KID))[first!.wordId]!.stats.firstTry).toBe(1);
    expect((await repo.loadSessions(KID))[0]!.events[0]).toMatchObject({ outcome: 'firstTry', gems: 2, promptToTapMs: 800, ladderStep: 0 });
    expect(await play.finish(BOOKS[0]!.id)).toBe(3);
    expect((await repo.loadState(KID)).reads).toEqual({ [BOOKS[0]!.id]: 1 });
    expect(repo.gems(KID)).toBe(5);
  });

  it('starts a new session after 30 minutes hidden', async () => {
    let now = new Date(2026, 0, 5, 12).getTime();
    const repo = new LocalReadingRepo(localStorage, () => now);
    const play = await createPlay(repo, KID, { now: () => now });
    await play.pause('b', 'w-hop', { outcome: 'noTap', unpromptedError: false }, null);
    play.hidden();
    now += 31 * 60_000;
    play.shown();
    await play.pause('b', 'w-hop', { outcome: 'noTap', unpromptedError: false }, null);
    expect(await repo.loadSessions(KID)).toHaveLength(2);
  });
});
