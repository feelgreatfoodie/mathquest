import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script, no types
import { canonicalJson, makePicture, parseArgs, readingDocs, readingProbe } from './reading-live-probe.mjs';
// @ts-expect-error plain .mjs script, no types
import { hashPin, makeProbe } from './deploy-probe.mjs';

type Data = Record<string, unknown>;
const P = { familyUid: 'probe-fam', kidId: 'probe-kid', name: 'zprobeabc', nameKey: 'zprobeabc', pin: '1234', wrongPin: '4321' };
const KID = 'families/probe-fam/kids/probe-kid';

/** The Admin SDK calls the probe and deploy-probe's helpers make, over a Map. */
function fakeDb(initial: Record<string, Data> = {}) {
  const docs = new Map<string, Data>(Object.entries(initial));
  const touched: string[] = [];
  const ref = (path: string) => ({
    path,
    set: async (d: Data) => void (touched.push(path), docs.set(path, structuredClone(d))),
    get: async () => ({ exists: docs.has(path), data: () => structuredClone(docs.get(path)) }),
    delete: async () => void (touched.push(path), docs.delete(path)),
  });
  return {
    docs,
    touched,
    doc: ref,
    collection: () => ({ where: () => ({ get: async () => ({ docs: [] }) }) }),
    recursiveDelete: async (r: { path: string }) => {
      for (const k of [...docs.keys()]) if (k === r.path || k.startsWith(`${r.path}/`)) docs.delete(k);
    },
    runTransaction: async (fn: (tx: unknown) => Promise<void>) =>
      fn({
        get: (r: ReturnType<typeof ref>) => r.get(),
        set: (r: ReturnType<typeof ref>, d: Data) => void r.set(d),
        delete: (r: ReturnType<typeof ref>) => void r.delete(),
      }),
  };
}

/** A site that behaves: locked until reading/access is on, then the rack with the stored gems. */
const goodSite = (db: ReturnType<typeof fakeDb>) => async () =>
  db.docs.get(`${KID}/reading/access`)?.on === true ? { screen: 'rack', gems: String((db.docs.get(KID)!.game as { gems: number }).gems) } : { screen: 'locked' };

/** What a first-try pause does on a site that behaves: 2 gems on the kid doc and 2 earned today, only with access on. */
const payTwo = async (db: ReturnType<typeof fakeDb>, gems = 2) => {
  if (db.docs.get(`${KID}/reading/access`)?.on !== true) return;
  const kid = db.docs.get(KID)!;
  const game = kid.game as { gems: number };
  db.docs.set(KID, { ...kid, game: { ...game, gems: game.gems + gems } });
  db.docs.set(`${KID}/reading/state`, { readingGemsToday: { date: '2026-01-05', earned: gems } });
};
type Hooks = { paid: () => Promise<void>; off: () => Promise<void> };
/** A first pause that pays, then a second one made after access went off, which locks and pays nothing. */
const goodPlay = (db: ReturnType<typeof fakeDb>) => async (_who: unknown, hooks: Hooks) => {
  await payTwo(db);
  await hooks.paid();
  await hooks.off();
  await payTwo(db);
  return { screen: 'locked' };
};

const run = (db: ReturnType<typeof fakeDb>, visit = goodSite(db), play = goodPlay(db)) => readingProbe({ db, visit, play, p: P, wait: async () => undefined });

describe('reading-live-probe, the pauses', () => {
  it('opens a pause as the pictures kid, then turns access off before the next one', async () => {
    const db = fakeDb({ 'meta/parentCount': { count: 3 } });
    const seen: unknown[] = [];
    const play = goodPlay(db);
    const r = await run(db, goodSite(db), async (who, hooks) => (seen.push(who, db.docs.get(`${KID}/reading/access`)?.on), play(who, hooks)));
    expect(r).toEqual({ ok: true, problems: [] });
    expect(seen).toEqual([{ name: 'zprobeabc', picture: expect.stringMatching(/^[a-i]{4}$/) }, true]);
  });

  it('fails when the first-try pause pays anything but 2', async () => {
    for (const paid of [0, 1, 3]) {
      const db = fakeDb({ 'meta/parentCount': { count: 3 } });
      const r = await run(db, goodSite(db), async (_who, hooks) => {
        await payTwo(db, paid);
        await hooks.paid();
        await hooks.off();
        return { screen: 'locked' };
      });
      expect(r.problems[0], String(paid)).toMatch(new RegExp(`first-try pause: gems ${37 + paid}, want 39`));
      expect([...db.docs.keys()]).toEqual(['meta/parentCount']);
    }
  });

  it('fails when the pause after access off pays, or does not lock', async () => {
    const db = fakeDb({ 'meta/parentCount': { count: 3 } });
    const r = await run(db, goodSite(db), async (_who, hooks) => {
      await payTwo(db);
      await hooks.paid();
      await hooks.off();
      const kid = db.docs.get(KID)!;
      db.docs.set(KID, { ...kid, game: { ...(kid.game as object), gems: 41 } });
      return { screen: 'rack' };
    });
    expect(r.problems).toEqual(['access off: got rack, want locked', 'access off: gems 41, want 39']);
  });

  it('fails when anything on the kid doc but game.gems changes during the pauses', async () => {
    const db = fakeDb({ 'meta/parentCount': { count: 3 } });
    const play = goodPlay(db);
    const r = await run(db, goodSite(db), async (who, hooks) => {
      const out = await play(who, hooks);
      db.docs.set(KID, { ...db.docs.get(KID)!, touched: true });
      return out;
    });
    expect(r.problems).toEqual(['kid doc changed beyond game.gems during the pauses']);
  });
});

describe('reading-live-probe pieces (no network)', () => {
  it('defaults to reading.rezzed.ai and wants a project', () => {
    expect(parseArgs(['--project', 'my-proj-1'])).toEqual({ project: 'my-proj-1', url: 'https://reading.rezzed.ai/' });
    expect(parseArgs(['--project', 'my-proj-1', '--url', 'https://x.example.com'])).toEqual({ project: 'my-proj-1', url: 'https://x.example.com' });
    expect(parseArgs([])).toBeNull();
  });

  it('canonical JSON ignores key order and keeps every value', () => {
    expect(canonicalJson({ b: [2, { d: 1, c: null }], a: 'x' })).toBe(canonicalJson({ a: 'x', b: [2, { c: null, d: 1 }] }));
    expect(canonicalJson({ a: 1 })).not.toBe(canonicalJson({ a: 2 }));
    expect(canonicalJson({ a: [1, 2] })).not.toBe(canonicalJson({ a: [2, 1] }));
  });

  it('makes a 4 picture PIN from a to i', () => {
    for (let i = 0; i < 20; i++) expect(makePicture()).toMatch(/^[a-i]{4}$/);
  });

  it('adds the picture PIN to the pinIndex row, hashed like setKidPicturePin, and sets a gem count to look for', () => {
    const salt = Buffer.alloc(16, 2);
    const docs = Object.fromEntries(readingDocs(P, 'abcd', 5, salt)) as Record<string, Data>;
    expect((docs['pinIndex/probe-fam/kids/probe-kid']!.pic as Data).hash).toBe(hashPin('abcd', salt).toString('hex'));
    expect((docs[KID]!.game as Data).gems).toBe(37);
  });

  it('imports deploy-probe’s create and cleanup helpers and copies neither', () => {
    const src = readFileSync(new URL('./reading-live-probe.mjs', import.meta.url), 'utf8');
    expect(src).toMatch(/import \{[^}]*\bcleanup\b[^}]*\bcreate\b[^}]*\} from '\.\/deploy-probe\.mjs'/);
    expect(src).not.toMatch(/parentCount'\)[\s\S]*tx\.set|recursiveDelete/);
  });

  it('passes a good site: locked, then rack, kid doc equal, parentCount restored, nothing left', async () => {
    const db = fakeDb({ 'meta/parentCount': { count: 3 } });
    expect(await run(db)).toEqual({ ok: true, problems: [] });
    expect([...db.docs.keys()]).toEqual(['meta/parentCount']);
    expect(db.docs.get('meta/parentCount')).toEqual({ count: 3 });
  });

  it('adds a digits kid: no picture hash, no flag, no second nameKeys claim', () => {
    const docs = Object.fromEntries(readingDocs(P, 'abcd', 5)) as Record<string, Data>;
    expect(docs['pinIndex/probe-fam/kids/probe-kid-digits']).toMatchObject({ nameKey: 'zprobeabcd' });
    expect(docs['pinIndex/probe-fam/kids/probe-kid-digits']).not.toHaveProperty('pic');
    expect(docs[`${KID}-digits`]).not.toHaveProperty('hasPicturePin');
    expect(docs[KID]!.hasPicturePin).toBe(true);
    expect(Object.keys(docs).filter((p) => p.startsWith('nameKeys/'))).toEqual(['nameKeys/zprobeabc']);
  });

  it('signs in both kinds, and fails when the digits kid sees the picture grid', async () => {
    const db = fakeDb({ 'meta/parentCount': { count: 3 } });
    const good = goodSite(db);
    const seen: unknown[] = [];
    await readingProbe({ db, p: P, picture: 'abcd', visit: async (v: unknown) => (seen.push(v), good()) });
    expect(seen).toEqual([{ name: 'zprobeabcd', pin: '1234' }, { name: 'zprobeabc', picture: 'abcd' }, { name: 'zprobeabc', picture: 'abcd' }]);

    const bad = fakeDb({ 'meta/parentCount': { count: 3 } });
    const site = goodSite(bad);
    const r = await run(bad, (async (v: { pin?: string }) => (v.pin ? { screen: 'grid' } : site())) as never);
    expect(r.problems).toEqual(['digits kid: got grid, want locked']);
    expect([...bad.docs.keys()]).toEqual(['meta/parentCount']);
  });

  it('writes under the throwaway family only', async () => {
    const db = fakeDb({ 'meta/parentCount': { count: 3 } });
    await run(db);
    expect(db.touched.filter((p) => !/probe-fam|zprobeabc|^meta\/parentCount$/.test(p))).toEqual([]);
  });

  it('fails when the app changes the kid doc, and still cleans up', async () => {
    const db = fakeDb({ 'meta/parentCount': { count: 3 } });
    const good = goodSite(db);
    const r = await run(db, async () => {
      const out = await good();
      if (out.screen === 'rack') await db.doc(KID).set({ ...db.docs.get(KID)!, touched: true });
      return out;
    });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toContain('kid doc changed');
    expect([...db.docs.keys()]).toEqual(['meta/parentCount']);
  });

  it('fails on a rack before access, a wrong gem count, or a visit that throws', async () => {
    const open = await run(fakeDb(), async () => ({ screen: 'rack', gems: '37' }));
    expect(open.problems.join()).toContain('want locked');
    const db = fakeDb();
    const wrong = await run(db, async () => (db.docs.has(`${KID}/reading/access`) ? { screen: 'rack', gems: '0' } : { screen: 'locked' }));
    expect(wrong.problems).toEqual(['access on: gems read "0", want 37']);
    const dead = fakeDb({ 'meta/parentCount': { count: 3 } });
    const thrown = await run(dead, async () => {
      throw new Error('page did not load');
    });
    expect(thrown.problems.join()).toContain('page did not load');
    expect(dead.docs.get('meta/parentCount')).toEqual({ count: 3 });
  });

  it('does not decrement parentCount when create fails before its +1 commits', async () => {
    const db = fakeDb({ 'meta/parentCount': { count: 3 } });
    db.runTransaction = async () => {
      throw new Error('transaction aborted');
    };
    const r = await run(db);
    // The cleanup's own transaction would fail the same way, so also check no write reached the count.
    expect(r.ok).toBe(false);
    expect(db.touched).not.toContain('meta/parentCount');
    expect(r.problems.join()).not.toContain('cleanup failed');
    expect(db.docs.get('meta/parentCount')).toEqual({ count: 3 });
  });

  it('uses a random throwaway identity by default', () => {
    expect(makeProbe().familyUid).toMatch(/^probe-/);
  });
});
