import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

// families/{uid}/kids/{kidId}/reading/access = { on, at } is Reading Quest's off switch. Only this family's parent writes
// it; the parent and the kid read it; reading/state and reading/settings have their own blocks, and every other reading/ id is closed. All names and ids are made up.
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

const ACCESS = `families/${FAM}/kids/${KID}/reading/access`;
const STATE = `families/${FAM}/kids/${KID}/reading/state`;
const good = () => ({ on: true, at: Timestamp.fromMillis(1_000) });

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-mathquest', firestore: { rules: RULES } });
});
afterAll(async () => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const uid of [FAM, OTHER_FAM]) await setDoc(doc(db, `parents/${uid}`), { email: `${uid}@example.com`, createdAt: 1 });
    await setDoc(doc(db, `families/${FAM}/kids/${KID}`), { id: KID, name: 'Kip', game: { gems: 5 } });
    await setDoc(doc(db, `families/${FAM}/kids/${SIB}`), { id: SIB, name: 'Pip', game: { gems: 5 } });
  });
});

const seed = (path: string, data: object) => env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), path), data));

describe('reading/access', () => {
  it('the parent creates, reads, updates and deletes it', async () => {
    const ref = doc(parent(), ACCESS);
    await assertSucceeds(setDoc(ref, good()));
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(updateDoc(ref, { on: false, at: Timestamp.fromMillis(2_000) }));
    await assertSucceeds(deleteDoc(ref));
  });

  it('the kid reads it, set or missing', async () => {
    await assertSucceeds(getDoc(doc(kid(), ACCESS)));
    await seed(ACCESS, good());
    await assertSucceeds(getDoc(doc(kid(), ACCESS)));
  });

  it('the kid cannot create, update or delete it', async () => {
    await assertFails(setDoc(doc(kid(), ACCESS), good()));
    await seed(ACCESS, { on: false, at: Timestamp.fromMillis(1) });
    await assertFails(updateDoc(doc(kid(), ACCESS), { on: true }));
    await assertFails(setDoc(doc(kid(), ACCESS), good()));
    await assertFails(deleteDoc(doc(kid(), ACCESS)));
  });

  it('a sibling, another family, an unregistered account and anonymous get nothing', async () => {
    await seed(ACCESS, good());
    for (const [who, db] of Object.entries(strangers())) {
      await assertFails(getDoc(doc(db, ACCESS))).catch((e) => Promise.reject(new Error(`${who} read: ${e}`)));
      await assertFails(setDoc(doc(db, ACCESS), good())).catch((e) => Promise.reject(new Error(`${who} write: ${e}`)));
      await assertFails(deleteDoc(doc(db, ACCESS))).catch((e) => Promise.reject(new Error(`${who} delete: ${e}`)));
    }
  });

  it('refuses bad shapes on create', async () => {
    const at = Timestamp.fromMillis(1);
    const bad = [{ on: true }, { at }, {}, { on: 'yes', at }, { on: 1, at }, { on: true, at: 1 }, { on: true, at: 'now' }, { on: true, at, extra: 1 }];
    for (const data of bad) await assertFails(setDoc(doc(parent(), ACCESS), data));
  });

  it('refuses bad shapes on update', async () => {
    await seed(ACCESS, good());
    await assertFails(updateDoc(doc(parent(), ACCESS), { on: 'true' }));
    await assertFails(updateDoc(doc(parent(), ACCESS), { at: 5 }));
    await assertFails(updateDoc(doc(parent(), ACCESS), { extra: true }));
  });
});

describe('every other reading doc', () => {
  const OTHER = `families/${FAM}/kids/${KID}/reading/other`;
  const stateDoc = () => ({ readingGemsToday: { date: new Date().toISOString().slice(0, 10), earned: 0 }, reads: {}, recentAwardIds: [], updatedAt: serverTimestamp() });

  it('is closed to the parent and the kid, read and write, and reading/ cannot be listed', async () => {
    await seed(ACCESS, good());
    await seed(OTHER, { a: 1 });
    for (const db of [parent(), kid()]) {
      await assertFails(getDoc(doc(db, OTHER)));
      await assertFails(setDoc(doc(db, OTHER), { a: 2 }));
      await assertFails(setDoc(doc(db, `families/${FAM}/kids/${KID}/reading/new`), good()));
      await assertFails(deleteDoc(doc(db, OTHER)));
      await assertFails(getDocs(collection(db, `families/${FAM}/kids/${KID}/reading`)));
    }
  });

  it('reading/state opens to the kid’s write only with access on', async () => {
    await assertFails(setDoc(doc(kid(), STATE), stateDoc()));
    await seed(ACCESS, { on: false, at: Timestamp.fromMillis(1) });
    await assertFails(setDoc(doc(kid(), STATE), stateDoc()));
    await seed(ACCESS, good());
    await assertSucceeds(setDoc(doc(kid(), STATE), stateDoc()));
  });
});
