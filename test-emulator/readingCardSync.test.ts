import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, Timestamp } from 'firebase/firestore';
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
});
