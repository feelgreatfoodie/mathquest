import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, increment, serverTimestamp, setDoc, Timestamp, writeBatch } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAwardQueue } from '../reading/src/data/awardQueue';
import { pay } from '../reading/src/data/pay';
import { FirestoreReadingRepo, type Award } from '../reading/src/data/readingRepo';
import { dayKey } from '../reading/src/engine/dayKey';

// reading/state's day lies within 1 day either side of the server's day (VECTOR ruling), so a wrong device clock cannot
// store a day that stops the gems for long. request.time cannot be moved in the emulator, so every day here is counted
// from the real clock. Made-up names.
const RULES = readFileSync(process.env.RULES_FILE ?? 'firestore.rules', 'utf8');
const FAM = 'fam-parent-uid';
const KID = 'kidkip0001';
const KID_PATH = `families/${FAM}/kids/${KID}`;
const STATE = `${KID_PATH}/reading/state`;
const DAY = 86_400_000;
const utcDay = (offset: number, hours = 0) => new Date(Date.now() + offset * DAY + hours * 3_600_000).toISOString().slice(0, 10);

let env: RulesTestEnvironment;
const kidDb = () => env.authenticatedContext(`kid_${KID}`, { role: 'kid', familyUid: FAM, kidId: KID }).firestore();
const state = (date: string, earned = 2) => ({ readingGemsToday: { date, earned }, reads: {}, recentAwardIds: ['a-1'], updatedAt: serverTimestamp() });
const seed = (path: string, data: object) => env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), path), data));
async function admin(path: string): Promise<Record<string, any>> {
  let out: Record<string, any> = {};
  await env.withSecurityRulesDisabled(async (ctx) => {
    out = (await getDoc(doc(ctx.firestore(), path))).data() ?? {};
  });
  return out;
}
const gems = async () => (await admin(KID_PATH)).game.gems as number;
const memory = (): Storage => {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) } as unknown as Storage;
};

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-mathquest-readingday', firestore: { rules: RULES } });
});
afterAll(async () => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed(KID_PATH, { id: KID, name: 'Kip', createdAt: 1, settings: {}, game: { gems: 42, xp: 1 } });
  await seed(`${KID_PATH}/reading/access`, { on: true, at: Timestamp.fromMillis(1) });
});

describe('the day in reading/state', () => {
  it('accepts the server’s yesterday, today and tomorrow', async () => {
    for (const d of [-1, 0, 1]) await assertSucceeds(setDoc(doc(kidDb(), STATE), state(utcDay(d))));
  });

  it('accepts the local day of a device at UTC-12 and at UTC+14', async () => {
    for (const hours of [-12, 14]) await assertSucceeds(setDoc(doc(kidDb(), STATE), state(utcDay(0, hours))));
  });

  it('refuses 2 days either way and any string that is not a date', async () => {
    for (const day of [utcDay(2), utcDay(-2), '2026-13-45', '2026-02-30', '0000-00-00']) {
      await assertFails(setDoc(doc(kidDb(), STATE), state(day))).catch((e) => Promise.reject(new Error(`${day}: ${e}`)));
    }
  });

  it('refuses the gem increment with it: the transaction is all or nothing', async () => {
    const db = kidDb();
    const batch = writeBatch(db);
    batch.update(doc(db, KID_PATH), { 'game.gems': increment(2) });
    batch.set(doc(db, STATE), state(utcDay(3)));
    await assertFails(batch.commit());
    expect(await gems()).toBe(42);
    expect(await admin(STATE)).toEqual({});
  });

  it('refuses a device 3 days ahead, keeps the award queued, and pays it once after the clock is right', async () => {
    let skew = 3 * DAY;
    const repo = new FirestoreReadingRepo(kidDb() as never, FAM, () => Date.now() + skew);
    const queue = createAwardQueue(repo, memory());
    const award: Award = { id: 'a-skew', kind: 'tap', base: 2 };
    queue.add(KID, award);
    expect(await queue.flush(KID)).toBe(0);
    expect([queue.waiting(KID), await gems()]).toEqual([2, 42]);
    skew = 0;
    expect(await queue.flush(KID)).toBe(2);
    expect([queue.waiting(KID), await gems()]).toEqual([0, 44]);
    expect(await repo.award(KID, award)).toBe(0);
    expect(await gems()).toBe(44);
  });

  it('lets a freeze end: the day pay() writes once the stored day has passed is accepted', async () => {
    // A stored day behind the device, at the cap. pay() starts a new day (pay.test.ts) and the rules take that day.
    const yesterday = dayKey(Date.now() - DAY);
    await seed(STATE, { ...state(yesterday, 150), updatedAt: Timestamp.fromMillis(1) });
    const next = pay({ readingGemsToday: { date: yesterday, earned: 150 }, reads: {}, recentAwardIds: [] }, { id: 'a-2', kind: 'tap', base: 2 }, { fullRate: 60, halfRate: 100 }, dayKey(Date.now()))!.next;
    expect(next.readingGemsToday).toEqual({ date: dayKey(Date.now()), earned: 2 });
    await assertSucceeds(setDoc(doc(kidDb(), STATE), { ...next, updatedAt: serverTimestamp() }));
  });
});
