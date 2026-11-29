// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAwardQueue } from './awardQueue';
import type { Award } from './pay';

// A refused award (plan D3, addendum N2 and N3). Made-up ids.
const KID = 'kid-kip';
const tap = (id: string): Award => ({ id, kind: 'tap', base: 2 });
const denied = () => Object.assign(new Error('refused'), { code: 'permission-denied' });
/** Refuses the ids in `bad`, pays the rest. */
const server = (bad: string[]) => {
  const paid: string[] = [];
  const award = vi.fn(async (_kid: string, a: Award) => {
    if (bad.includes(a.id)) throw denied();
    paid.push(a.id);
    return a.base;
  });
  return { repo: { award }, paid, calls: (id: string) => award.mock.calls.filter(([, a]) => a.id === id).length };
};
const ids = () => (JSON.parse(localStorage.getItem('reading:v1:pendingAwards') ?? '[]') as { kidId: string; award: Award }[]).map((p) => p.award.id);

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('a denied award', () => {
  it('is dropped, and Reading locks, when the server says access is off', async () => {
    const s = server(['a']);
    const onOff = vi.fn();
    const q = createAwardQueue(s.repo, localStorage, { accessOn: async () => false, onOff });
    q.add(KID, tap('a'));
    await q.flush(KID);
    expect([onOff.mock.calls.length, ids()]).toEqual([1, []]);
  });

  it('stays queued and is logged, with no lock, when access is on or cannot be read', async () => {
    for (const accessOn of [async () => true, async () => Promise.reject(new Error('offline'))]) {
      localStorage.clear();
      const onOff = vi.fn();
      const q = createAwardQueue(server(['a']).repo, localStorage, { accessOn, onOff });
      q.add(KID, tap('a'));
      await q.flush(KID);
      expect([onOff.mock.calls.length, ids()]).toEqual([0, ['a']]);
    }
    expect(console.warn).toHaveBeenCalled();
  });

  it('is tried 3 times an app open, then stepped over, and tried again at the next open', async () => {
    const s = server(['a']);
    const q = createAwardQueue(s.repo, localStorage, { accessOn: async () => true });
    for (const id of ['a', 'b', 'c']) q.add(KID, tap(id));
    for (let i = 1; i <= 3; i++) {
      expect(await q.flush(KID)).toBe(0);
      expect(s.calls('a')).toBe(i);
    }
    expect(s.paid).toEqual([]);
    expect(await q.flush(KID)).toBe(4);
    expect([s.paid, s.calls('a'), ids()]).toEqual([['b', 'c'], 3, ['a']]);
    await createAwardQueue(s.repo, localStorage, { accessOn: async () => true }).flush(KID);
    expect(s.calls('a')).toBe(4);
  });

  it('counts no attempt for a network error, which still stops the drain', async () => {
    const award = vi.fn(async () => Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' })));
    const q = createAwardQueue({ award }, localStorage, { accessOn: async () => true });
    q.add(KID, tap('a'));
    for (let i = 0; i < 5; i++) await q.flush(KID);
    expect(award).toHaveBeenCalledTimes(5);
  });
});

describe('two kids with one award id', () => {
  it('pays the first and leaves the other’s entry', async () => {
    const q = createAwardQueue(server([]).repo, localStorage);
    q.add(KID, tap('same'));
    q.add('kid-pip', tap('same'));
    await q.flush(KID);
    expect(q.waiting('kid-pip')).toBe(2);
  });
});
