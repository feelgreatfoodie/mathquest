import { readFileSync } from 'node:fs';
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, increment, runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FirestoreReadingRepo, type Award } from '../reading/src/data/readingRepo';
import { dayKey } from '../reading/src/engine/dayKey';
import { FirestoreRepo } from '../src/data/firestoreRepo';
import { normalizeKid, type Kid } from '../src/engine/models';

// The one Reading write on the kid doc: the gem transaction, against the real rules, signed in as the kid. Made-up names.
const RULES = readFileSync(process.env.RULES_FILE ?? 'firestore.rules', 'utf8');
const FAM = 'fam-parent-uid';
const OTHER_FAM = 'fam-other-uid';
const KID = 'kidkip0001';
const SIB = 'kidpip0002';
const KID_PATH = `families/${FAM}/kids/${KID}`;
const STATE = `${KID_PATH}/reading/state`;
const ACCESS = `${KID_PATH}/reading/access`;
// The real clock: the rules take a day within 1 of the server's.
const NOW = Date.now();
const TODAY = dayKey(NOW);
const YESTERDAY = dayKey(NOW - 86_400_000);
// A game with a field today's code does not know, and Math Quest's own throttle count.
const GAME = { xp: 300, gems: 42, streakDays: 1, lastPlayedDay: null, bestCombo: 2, heroes: ['knight'], hero: 'knight', gemsEarnedToday: 7, gemsDay: TODAY, someLaterField: { a: 1 } };

let env: RulesTestEnvironment;
const kidAs = (familyUid: string, kidId: string) => env.authenticatedContext(`kid_${kidId}`, { role: 'kid', familyUid, kidId }).firestore();
const kidDb = () => kidAs(FAM, KID);
const parentDb = () => env.authenticatedContext(FAM, { email: 'parent@example.com', email_verified: true }).firestore();
const repo = (db = kidDb()) => new FirestoreReadingRepo(db as never, FAM, () => NOW);
const tap = (id: string, base = 2): Award => ({ id, kind: 'tap', base });

async function admin(path: string): Promise<Record<string, any>> {
  let out: Record<string, any> = {};
  await env.withSecurityRulesDisabled(async (ctx) => {
    out = (await getDoc(doc(ctx.firestore(), path))).data() ?? {};
  });
  return out;
}
const seed = (path: string, data: object) => env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), path), data));
const gems = async () => (await admin(KID_PATH)).game.gems as number;
const today = async () => (await admin(STATE)).readingGemsToday as { date: string; earned: number };

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-mathquest-readinggems', firestore: { rules: RULES } });
});
afterAll(async () => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed(`parents/${FAM}`, { email: 'parent@example.com', createdAt: 1 });
  await seed(`families/${FAM}`, { createdAt: 1 });
  await seed(KID_PATH, { id: KID, name: 'Kip', createdAt: 1, settings: { sessionSize: 10, paceMultiplier: 3 }, game: GAME });
  await seed(`families/${FAM}/kids/${SIB}`, { id: SIB, name: 'Pip', createdAt: 2, settings: {}, game: GAME });
  await seed(ACCESS, { on: true, at: Timestamp.fromMillis(1) });
});

describe('the gem transaction', () => {
  it('raises game.gems by 2, leaves every other game key as it was and counts the day', async () => {
    const before = (await admin(KID_PATH)).game;
    expect(await repo().award(KID, tap('a-1'))).toBe(2);
    const after = (await admin(KID_PATH)).game;
    expect(after).toEqual({ ...before, gems: 44 });
    // Byte for byte, with the keys in one order (the server does not keep the map's order).
    const bytes = (g: object) => JSON.stringify(Object.entries(g).filter(([k]) => k !== 'gems').sort(([x], [y]) => x.localeCompare(y)));
    expect(bytes(after)).toBe(bytes(before));
    expect(await today()).toEqual({ date: TODAY, earned: 2 });
    expect((await admin(STATE)).recentAwardIds).toEqual(['a-1']);
  });

  it('pays the largest chest, 8, and counts the book finished', async () => {
    expect(await repo().award(KID, { id: 'c-1', kind: 'chest', base: 8, bookId: 'book-a' })).toBe(8);
    expect(await gems()).toBe(50);
    expect((await admin(STATE)).reads).toEqual({ 'book-a': 1 });
    await repo().award(KID, { id: 'c-2', kind: 'chest', base: 3, bookId: 'book-a' });
    await repo().award(KID, { id: 'c-2', kind: 'chest', base: 3, bookId: 'book-a' });
    expect((await admin(STATE)).reads).toEqual({ 'book-a': 2 });
  });

  it('refuses an increment of 11, in the transaction and as a lone kid-doc update', async () => {
    const db = kidDb();
    await assertFails(runTransaction(db, async (tx) => {
      await tx.get(doc(db, STATE));
      tx.update(doc(db, KID_PATH), { 'game.gems': increment(11) });
      tx.set(doc(db, STATE), { readingGemsToday: { date: TODAY, earned: 11 }, reads: {}, recentAwardIds: ['a-1'], updatedAt: serverTimestamp() });
    }));
    await assertFails(updateDoc(doc(kidDb(), KID_PATH), { 'game.gems': increment(11) }));
    expect(await gems()).toBe(42);
    expect(await admin(STATE)).toEqual({});
  });

  it('is refused with access off or missing', async () => {
    await seed(ACCESS, { on: false, at: Timestamp.fromMillis(2) });
    await assertFails(repo().award(KID, tap('a-1')));
    await env.withSecurityRulesDisabled(async (ctx) => deleteDoc(doc(ctx.firestore(), ACCESS)));
    await assertFails(repo().award(KID, tap('a-2')));
    expect(await gems()).toBe(42);
  });

  it('is refused to a sibling and to another family’s kid', async () => {
    await assertFails(repo(kidAs(FAM, SIB)).award(KID, tap('a-1')));
    await assertFails(repo(kidAs(OTHER_FAM, KID)).award(KID, tap('a-2')));
    expect(await gems()).toBe(42);
  });

  it('keeps Reading’s gems and a Math Quest run’s gems, one after the other', async () => {
    await repo().award(KID, tap('a-1'));
    const mq = new FirestoreRepo(kidDb() as never, FAM);
    const after = await mq.applyGameDelta(KID, { gems: 5, xp: 10 });
    expect(after.gems).toBe(42 + 2 + 5);
    expect(await gems()).toBe(49);
  });

  it('pays one award id once', async () => {
    expect(await repo().award(KID, tap('a-1'))).toBe(2);
    expect(await repo().award(KID, tap('a-1'))).toBe(0);
    expect(await gems()).toBe(44);
  });

  it('pays A once and B once when A is retried after B', async () => {
    await repo().award(KID, tap('a'));
    await repo().award(KID, tap('b', 1));
    expect(await repo().award(KID, tap('a'))).toBe(0);
    expect(await gems()).toBe(45);
    expect((await today()).earned).toBe(3);
  });

  it('holds the last 10 award ids', async () => {
    for (let i = 1; i <= 11; i++) await repo().award(KID, tap(`a-${i}`, 1));
    expect((await admin(STATE)).recentAwardIds).toEqual(Array.from({ length: 10 }, (_, i) => `a-${i + 2}`));
  });

  it('counts a late award on the day it is paid, from today’s count', async () => {
    // The award was made yesterday and is paid now: it carries no day.
    await seed(STATE, { readingGemsToday: { date: TODAY, earned: 30 }, reads: {}, recentAwardIds: [], updatedAt: Timestamp.fromMillis(1) });
    await repo().award(KID, tap('late'));
    expect(await today()).toEqual({ date: TODAY, earned: 32 });
  });

  it('starts the count at 0 on a new day', async () => {
    await seed(STATE, { readingGemsToday: { date: YESTERDAY, earned: 90 }, reads: {}, recentAwardIds: [], updatedAt: Timestamp.fromMillis(1) });
    expect(await repo().award(KID, tap('a-1'))).toBe(2);
    expect(await today()).toEqual({ date: TODAY, earned: 2 });
  });

  it('follows the grown-up’s caps: 10 and 20 with 10 earned, a first try pays 1', async () => {
    await new FirestoreRepo(parentDb() as never, FAM).setReadingCaps(KID, { fullRate: 10, halfRate: 20 });
    await seed(STATE, { readingGemsToday: { date: TODAY, earned: 10 }, reads: {}, recentAwardIds: [], updatedAt: Timestamp.fromMillis(1) });
    expect(await repo().loadSettings(KID)).toEqual({ fullRate: 10, halfRate: 20 });
    expect(await repo().award(KID, tap('a-1'))).toBe(1);
    expect(await gems()).toBe(43);
  });

  it('pays nothing over the half rate and writes no gems, and still records the award', async () => {
    await seed(STATE, { readingGemsToday: { date: TODAY, earned: 100 }, reads: {}, recentAwardIds: [], updatedAt: Timestamp.fromMillis(1) });
    expect(await repo().award(KID, tap('a-1'))).toBe(0);
    expect(await gems()).toBe(42);
    expect((await admin(STATE)).recentAwardIds).toEqual(['a-1']);
  });
});

describe('cards and sessions through the repo', () => {
  it('saves and loads a card, and appends a session', async () => {
    const r = repo();
    const card = { wordId: 'w-hop', fsrs: { due: 1, stability: 0, difficulty: 0, elapsed_days: 0, scheduled_days: 0, learning_steps: 0, reps: 0, lapses: 0, state: 0, last_review: null }, ladderStep: 1 as const, cleanSessionsAtStep: 0, learned: false, firstTryDays: [], stats: { pauses: 1, firstTry: 1, afterTryAgain: 0, afterHelp: 0, noTap: 0 } };
    await r.saveCard(KID, card);
    expect(await r.loadCards(KID)).toEqual({ 'w-hop': card });
    const event = { ts: NOW, bookId: 'book-a', wordId: 'w-hop', ladderStep: 1 as const, promptToTapMs: null, outcome: 'noTap' as const, gems: 0 };
    const session = { id: 's-1', startedAt: NOW, endedAt: NOW, bookIds: ['book-a'], events: [event] };
    await r.appendEvents(KID, session);
    await r.appendEvents(KID, { ...session, endedAt: NOW + 1, events: [event, event] });
    expect((await admin(`${KID_PATH}/readingSessions/s-1`)).events).toHaveLength(2);
    expect(await r.loadState(KID)).toEqual({ today: { date: '', earned: 0 }, reads: {} });
    expect(await r.loadSettings(KID)).toEqual({ fullRate: 60, halfRate: 100 });
    expect(normalizeKid((await admin(KID_PATH)) as Kid).game.gems).toBe(42);
  });
});
