import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc, Timestamp } from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FirestoreRepo } from '../src/data/firestoreRepo';

// Removing a player takes Reading's docs with it (plan D5). Made-up names and ids.
const RULES = readFileSync(process.env.RULES_FILE ?? 'firestore.rules', 'utf8');
const FAM = 'fam-parent-uid';
const KID = 'kidkip0001';
const BASE = `families/${FAM}/kids/${KID}`;
let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-mathquest-readingdelete', firestore: { rules: RULES } });
});
afterAll(async () => env.cleanup());

describe('deleteKid', () => {
  it('removes a player who has no Reading docs', async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `parents/${FAM}`), { email: 'parent@example.com', createdAt: 1 });
      await setDoc(doc(ctx.firestore(), BASE), { id: KID, name: 'Kip', game: { gems: 1 } });
    });
    const parent = env.authenticatedContext(FAM, { email: 'parent@example.com', email_verified: true }).firestore();
    await new FirestoreRepo(parent as never, FAM).deleteKid(KID);
    await env.withSecurityRulesDisabled(async (ctx) => expect((await getDoc(doc(ctx.firestore(), BASE))).exists()).toBe(false));
  });

  it('leaves no reading doc, card or session', async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const at = Timestamp.fromMillis(1);
      await setDoc(doc(db, `parents/${FAM}`), { email: 'parent@example.com', createdAt: 1 });
      await setDoc(doc(db, BASE), { id: KID, name: 'Kip', game: { gems: 1 } });
      await setDoc(doc(db, `${BASE}/reading/access`), { on: true, at });
      await setDoc(doc(db, `${BASE}/reading/state`), { reads: {} });
      await setDoc(doc(db, `${BASE}/reading/settings`), { fullRate: 60, halfRate: 100, at });
      for (const w of ['w-hop', 'w-log']) await setDoc(doc(db, `${BASE}/readingCards/${w}`), { wordId: w });
      await setDoc(doc(db, `${BASE}/readingSessions/s-1`), { id: 's-1' });
    });
    const parent = env.authenticatedContext(FAM, { email: 'parent@example.com', email_verified: true }).firestore();
    await new FirestoreRepo(parent as never, FAM).deleteKid(KID);
    await env.withSecurityRulesDisabled(async (ctx) => {
      for (const col of ['reading', 'readingCards', 'readingSessions']) {
        expect((await getDocs(collection(ctx.firestore(), `${BASE}/${col}`))).docs.map((d) => d.id), col).toEqual([]);
      }
    });
  });
});
