// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAwardQueue } from './awardQueue';
import type { Award } from './pay';
import { LocalReadingRepo } from './readingRepo';

// Offline gems (plan D8, ruling 2): queued under reading:v1:pendingAwards, at most 100, paid in order. Made-up ids.
const KID = 'kid-kip';
const tap = (id: string, base = 2): Award => ({ id, kind: 'tap', base });
const online = () => {
  const paid: string[] = [];
  let up = false;
  const repo = {
    award: vi.fn(async (_kid: string, a: Award) => {
      if (!up) throw Object.assign(new Error('offline'), { code: 'unavailable' });
      paid.push(a.id);
      return a.base;
    }),
  };
  return { repo, paid, go: (v: boolean) => (up = v) };
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('the award queue', () => {
  it('keeps awards while offline and pays them in order, one at a time, when the server answers', async () => {
    const net = online();
    const q = createAwardQueue(net.repo);
    q.add(KID, tap('a'));
    q.add(KID, tap('b', 1));
    expect(await q.flush(KID)).toBe(0);
    expect(net.repo.award).toHaveBeenCalledTimes(1);
    expect(q.waiting(KID)).toBe(3);
    net.go(true);
    expect(await q.flush(KID)).toBe(3);
    expect(net.paid).toEqual(['a', 'b']);
    expect(q.waiting(KID)).toBe(0);
  });

  it('keeps its awards across app opens', () => {
    createAwardQueue(online().repo).add(KID, tap('a'));
    expect(createAwardQueue(online().repo).waiting(KID)).toBe(2);
    expect(JSON.parse(localStorage.getItem('reading:v1:pendingAwards')!)).toEqual([{ kidId: KID, award: tap('a') }]);
  });

  it('refuses and logs the 101st award, and keeps the 100 older ones', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const net = online();
    const q = createAwardQueue(net.repo);
    for (let i = 1; i <= 100; i++) expect(q.add(KID, tap(`a-${i}`, 1))).toBe(true);
    expect(q.add(KID, tap('a-101', 1))).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(q.waiting(KID)).toBe(100);
    net.go(true);
    await q.flush(KID);
    expect(net.paid).toEqual(Array.from({ length: 100 }, (_, i) => `a-${i + 1}`));
  });

  it('holds 100 a kid: one kid’s full queue refuses that kid’s 101st and still takes and pays another kid’s award', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const net = online();
    const q = createAwardQueue(net.repo);
    for (let i = 1; i <= 100; i++) q.add(KID, tap(`a-${i}`, 1));
    expect(q.add('kid-pip', tap('p', 2))).toBe(true);
    expect(q.waiting('kid-pip')).toBe(2);
    expect(q.add(KID, tap('a-101', 1))).toBe(false);
    net.go(true);
    expect(await q.flush('kid-pip')).toBe(2);
    expect(q.waiting(KID)).toBe(100);
    expect(JSON.parse(localStorage.getItem('reading:v1:pendingAwards')!)).toHaveLength(100);
  });

  it('pays each award once when two flushes run together', async () => {
    const net = online();
    net.go(true);
    const q = createAwardQueue(net.repo);
    q.add(KID, tap('a'));
    q.add(KID, tap('b'));
    await Promise.all([q.flush(KID), q.flush(KID)]);
    expect(net.paid).toEqual(['a', 'b']);
  });

  it('pays only the signed-in kid’s awards', async () => {
    const net = online();
    net.go(true);
    const q = createAwardQueue(net.repo);
    q.add('kid-pip', tap('p'));
    q.add(KID, tap('a'));
    expect(await q.flush(KID)).toBe(2);
    expect(net.paid).toEqual(['a']);
    expect(q.waiting('kid-pip')).toBe(2);
  });

  it('does not queue an award of nothing', () => {
    const q = createAwardQueue(online().repo);
    expect(q.add(KID, tap('none', 0))).toBe(true);
    expect(q.waiting(KID)).toBe(0);
    expect(localStorage.getItem('reading:v1:pendingAwards')).toBeNull();
    // The next award, worth something, is queued.
    q.add(KID, tap('some', 1));
    expect(q.waiting(KID)).toBe(1);
  });
});

describe('the local mirror', () => {
  const now = () => new Date(2026, 0, 5, 12).getTime();

  it('pays once per award id into its own wallet and counts the day', async () => {
    const repo = new LocalReadingRepo(localStorage, now);
    expect(await repo.award(KID, tap('a'))).toBe(2);
    expect(await repo.award(KID, tap('a'))).toBe(0);
    await repo.award(KID, { id: 'c', kind: 'chest', base: 5, bookId: 'book-a' });
    expect(repo.gems(KID)).toBe(7);
    expect(await repo.loadState(KID)).toEqual({ today: { date: '2026-01-05', earned: 7 }, reads: { 'book-a': 1 } });
    expect(Object.keys(localStorage).every((k) => k.startsWith('reading:v1:'))).toBe(true);
  });

  it('keeps cards and sessions, and the default caps', async () => {
    const repo = new LocalReadingRepo(localStorage, now);
    const card = { wordId: 'w-hop' } as never;
    await repo.saveCard(KID, card);
    await repo.appendEvents(KID, { id: 's-1', startedAt: 1, endedAt: 1, bookIds: [], events: [] });
    expect(await repo.loadCards(KID)).toEqual({ 'w-hop': card });
    expect(await repo.loadSettings(KID)).toEqual({ fullRate: 60, halfRate: 100 });
    expect(localStorage.getItem(`reading:v1:${KID}:session:s-1`)).not.toBeNull();
  });
});
