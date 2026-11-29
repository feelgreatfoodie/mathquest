import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { disableNetwork, doc, enableNetwork, getDoc, setDoc, Timestamp } from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FirestoreReadingRepo } from '../reading/src/data/readingRepo';
import { newCard } from '../reading/src/engine/cards';
import { createCardSync } from '../reading/src/session/cardSync';

// A refused card write (addendum N1): a second device is behind, and its outcome is applied to the server's card. Made-up ids.
const RULES = readFileSync(process.env.RULES_FILE ?? 'firestore.rules', 'utf8');
const FAM = 'fam-parent-uid';
const KID = 'kidkip0001';
const PATH = `families/${FAM}/kids/${KID}`;
let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-mathquest-cardsync', firestore: { rules: RULES } });
});
afterAll(async () => env.cleanup());

const withCounts = (n: number) => ({ ...newCard('w-hop', 0), stats: { pauses: n, firstTry: n - 1, afterTryAgain: 1, afterHelp: 0, noTap: 0 } });

describe('two devices on one card', () => {
  it('ends with both devices’ counts when the one behind records a pause', async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), PATH), { id: KID, name: 'Kip', game: { gems: 0 } });
      await setDoc(doc(ctx.firestore(), `${PATH}/reading/access`), { on: true, at: Timestamp.fromMillis(1) });
    });
    const device = () => new FirestoreReadingRepo(env.authenticatedContext(`kid_${KID}`, { role: 'kid', familyUid: FAM, kidId: KID }).firestore() as never, FAM);
    await device().saveCard(KID, withCounts(5));
    const b = createCardSync(device(), KID, { 'w-hop': withCounts(3) });
    await b.record('w-hop', { outcome: 'firstTry', unpromptedError: false }, Date.now());
    let stored: Record<string, any> = {};
    await env.withSecurityRulesDisabled(async (ctx) => {
      stored = (await getDoc(doc(ctx.firestore(), `${PATH}/readingCards/w-hop`))).data()!;
    });
    expect([stored.stats.pauses, stored.stats.firstTry]).toEqual([6, 5]);
    expect(b.cards['w-hop']!.stats.pauses).toBe(6);
  });

  it('counts each outcome once when the device behind recorded them offline (F2)', async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), PATH), { id: KID, name: 'Kip', game: { gems: 0 } });
      await setDoc(doc(ctx.firestore(), `${PATH}/reading/access`), { on: true, at: Timestamp.fromMillis(1) });
    });
    const open = () => env.authenticatedContext(`kid_${KID}`, { role: 'kid', familyUid: FAM, kidId: KID }).firestore() as never;
    const base = 3;
    await new FirestoreReadingRepo(open(), FAM).saveCard(KID, withCounts(base));
    const dbB = open();
    const b = createCardSync(new FirestoreReadingRepo(dbB, FAM), KID, { 'w-hop': withCounts(base) });
    await disableNetwork(dbB);
    // Device A gets 2 ahead while B is offline.
    await new FirestoreReadingRepo(open(), FAM).saveCard(KID, withCounts(base + 2));
    const writes = [1, 2, 3].map((i) => b.record('w-hop', { outcome: 'firstTry', unpromptedError: false }, i));
    await enableNetwork(dbB);
    await Promise.all(writes);
    // A write queued behind a refused one settles after its own promise: let every write land.
    await new Promise((r) => setTimeout(r, 2000));
    let stored: Record<string, any> = {};
    await env.withSecurityRulesDisabled(async (ctx) => {
      stored = (await getDoc(doc(ctx.firestore(), `${PATH}/readingCards/w-hop`))).data()!;
    });
    expect(stored.stats.pauses).toBe(base + 2 + 3);
    expect(b.cards['w-hop']!.stats.pauses).toBe(base + 2 + 3);
  });
});
