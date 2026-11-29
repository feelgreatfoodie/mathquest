import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

// readingCards/{wordId}: Reading Quest's word cards. A kid writes them only while reading/access says on, and a write
// never lowers a card's counters. All names are made up.
const RULES = readFileSync(process.env.RULES_FILE ?? 'firestore.rules', 'utf8');
const FAM = 'fam-parent-uid';
const OTHER_FAM = 'fam-other-uid';
const KID = 'kidkip0001';
const SIB = 'kidpip0002';

let env: RulesTestEnvironment;
const google = (uid: string) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore();
const kidAs = (familyUid: string, kidId: string) => env.authenticatedContext(`kid_${kidId}`, { role: 'kid', familyUid, kidId }).firestore();
const parent = () => google(FAM);
const kid = () => kidAs(FAM, KID);
const strangers = () => ({
  sibling: kidAs(FAM, SIB),
  'other family parent': google(OTHER_FAM),
  'other family kid': kidAs(OTHER_FAM, KID),
  'unregistered account': google('stranger-uid'),
  anonymous: env.unauthenticatedContext().firestore(),
});

const BASE = `families/${FAM}/kids/${KID}`;
const ACCESS = `${BASE}/reading/access`;
const CARD = `${BASE}/readingCards/w-hop`;

const STATS = { pauses: 2, firstTry: 1, afterTryAgain: 1, afterHelp: 0, noTap: 0 };
const card = (over: Record<string, unknown> = {}) => ({
  wordId: 'w-hop', fsrs: { due: 1, stability: 1 }, ladderStep: 1, cleanSessionsAtStep: 0, learned: false, firstTryDays: [], stats: STATS, updatedAt: serverTimestamp(), ...over,
});
const without = (o: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
const seed = (path: string, data: object) => env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), path), data));
const access = (on: boolean) => seed(ACCESS, { on, at: Timestamp.fromMillis(1) });
const stored = () => ({ ...card(), updatedAt: Timestamp.fromMillis(1) });

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-mathquest-readingcards', firestore: { rules: RULES } });
});
afterAll(async () => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const uid of [FAM, OTHER_FAM]) await setDoc(doc(db, `parents/${uid}`), { email: `${uid}@example.com`, createdAt: 1 });
    await setDoc(doc(db, BASE), { id: KID, name: 'Kip', game: { gems: 5 } });
    await setDoc(doc(db, `families/${FAM}/kids/${SIB}`), { id: SIB, name: 'Pip', game: { gems: 5 } });
  });
  await access(true);
});

describe('readingCards', () => {
  it('the kid creates and updates a card with access on; the parent reads and deletes it', async () => {
    await assertSucceeds(setDoc(doc(kid(), CARD), card()));
    await assertSucceeds(setDoc(doc(kid(), CARD), card({ ladderStep: 4, learned: true, cleanSessionsAtStep: 7, firstTryDays: ['a', 'b', 'c', 'd', 'e'], stats: { ...STATS, pauses: 3 } })));
    await assertSucceeds(getDoc(doc(kid(), CARD)));
    await assertSucceeds(getDocs(collection(parent(), `${BASE}/readingCards`)));
    await assertFails(deleteDoc(doc(kid(), CARD)));
    await assertFails(setDoc(doc(parent(), `${BASE}/readingCards/w-log`), card({ wordId: 'w-log' })));
    await assertSucceeds(deleteDoc(doc(parent(), CARD)));
  });

  it('never lowers a counter', async () => {
    await seed(CARD, stored());
    for (const key of Object.keys(STATS) as (keyof typeof STATS)[]) {
      if (STATS[key] === 0) await seed(CARD, { ...stored(), stats: { ...STATS, [key]: 1 } });
      else await seed(CARD, stored());
      const lower = STATS[key] === 0 ? 0 : STATS[key] - 1;
      await assertFails(setDoc(doc(kid(), CARD), card({ stats: { ...STATS, [key]: lower } }))).catch((e) => Promise.reject(new Error(`${key}: ${e}`)));
    }
  });

  it('refuses bad shapes and ids', async () => {
    const bad: Record<string, Record<string, unknown>> = {
      'extra key': card({ extra: 1 }),
      'wordId differs from the doc id': card({ wordId: 'w-log' }),
      'step 5': card({ ladderStep: 5 }),
      'step -1': card({ ladderStep: -1 }),
      'step 1.5': card({ ladderStep: 1.5 }),
      'clean -1': card({ cleanSessionsAtStep: -1 }),
      'learned not bool': card({ learned: 'no' }),
      '6 days': card({ firstTryDays: ['a', 'b', 'c', 'd', 'e', 'f'] }),
      'days not a list': card({ firstTryDays: 'a' }),
      'fsrs not a map': card({ fsrs: 3 }),
      'an extra counter': card({ stats: { ...STATS, extra: 1 } }),
      'a missing counter': card({ stats: without(STATS, 'noTap') }),
      'a client time': card({ updatedAt: Timestamp.fromMillis(5) }),
    };
    for (const key of Object.keys(card())) bad[`no ${key}`] = without(card(), key);
    for (const [name, data] of Object.entries(bad)) await assertFails(setDoc(doc(kid(), CARD), data)).catch((e) => Promise.reject(new Error(`${name}: ${e}`)));
    for (const id of ['hop', 'w-Hop', 'w-hop2', 'w-abcdefghijklm', 'w-']) {
      await assertFails(setDoc(doc(kid(), `${BASE}/readingCards/${id}`), card({ wordId: id }))).catch((e) => Promise.reject(new Error(`${id}: ${e}`)));
    }
  });

  it('is refused with access off or missing, and to every stranger', async () => {
    await seed(CARD, stored());
    for (const [who, db] of Object.entries(strangers())) {
      await assertFails(getDoc(doc(db, CARD))).catch((e) => Promise.reject(new Error(`${who} read: ${e}`)));
      await assertFails(setDoc(doc(db, CARD), card())).catch((e) => Promise.reject(new Error(`${who} write: ${e}`)));
      await assertFails(deleteDoc(doc(db, CARD))).catch((e) => Promise.reject(new Error(`${who} delete: ${e}`)));
    }
    await access(false);
    await assertFails(setDoc(doc(kid(), CARD), card()));
    await env.withSecurityRulesDisabled(async (ctx) => deleteDoc(doc(ctx.firestore(), ACCESS)));
    await assertFails(setDoc(doc(kid(), CARD), card()));
  });
});
