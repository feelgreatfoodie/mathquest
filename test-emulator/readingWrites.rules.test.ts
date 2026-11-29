import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

// Reading Quest's own docs: reading/state, reading/settings and readingSessions/{id} (readingCards is in
// readingCards.rules.test.ts). A kid writes state and sessions only while reading/access says on. All names are made up.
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
const STATE = `${BASE}/reading/state`;
const SETTINGS = `${BASE}/reading/settings`;
const SESSION = `${BASE}/readingSessions/s-1`;

/** The rules take a day within 1 of the server's, so the days here are counted from the real clock. */
const utcDay = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const state = (over: Record<string, unknown> = {}) => ({
  readingGemsToday: { date: utcDay(), earned: 4 },
  reads: {},
  recentAwardIds: ['a-1'],
  updatedAt: serverTimestamp(),
  ...over,
});
const settings = (over: Record<string, unknown> = {}) => ({ fullRate: 60, halfRate: 100, at: serverTimestamp(), ...over });
const session = (over: Record<string, unknown> = {}) => ({ id: 's-1', startedAt: 1_000, endedAt: 2_000, bookIds: ['book-a'], events: [{ n: 1 }], ...over });
const events = (n: number) => Array.from({ length: n }, (_, i) => ({ n: i }));
const without = (o: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

const seed = (path: string, data: object) => env.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), path), data));
const access = (on: boolean) => seed(ACCESS, { on, at: Timestamp.fromMillis(1) });
const stored = () => ({ ...state(), updatedAt: Timestamp.fromMillis(1) });

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-mathquest-readingwrites', firestore: { rules: RULES } });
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

describe('reading/state', () => {
  it('the kid creates and updates it with access on; the kid and the parent read it; only the parent deletes it', async () => {
    await assertSucceeds(setDoc(doc(kid(), STATE), state()));
    await assertSucceeds(setDoc(doc(kid(), STATE), state({ reads: { 'book-a': 1 } })));
    await assertSucceeds(getDoc(doc(kid(), STATE)));
    await assertSucceeds(getDoc(doc(parent(), STATE)));
    await assertFails(deleteDoc(doc(kid(), STATE)));
    await assertFails(setDoc(doc(parent(), STATE), state()));
    await assertSucceeds(deleteDoc(doc(parent(), STATE)));
  });

  it('is refused with access off or missing', async () => {
    await access(false);
    await assertFails(setDoc(doc(kid(), STATE), state()));
    await env.withSecurityRulesDisabled(async (ctx) => deleteDoc(doc(ctx.firestore(), ACCESS)));
    await assertFails(setDoc(doc(kid(), STATE), state()));
    await seed(STATE, stored());
    await assertFails(setDoc(doc(kid(), STATE), state()));
    await assertSucceeds(getDoc(doc(kid(), STATE)));
  });

  it('closes to a sibling, another family, an unregistered account and anonymous', async () => {
    await seed(STATE, stored());
    for (const [who, db] of Object.entries(strangers())) {
      await assertFails(getDoc(doc(db, STATE))).catch((e) => Promise.reject(new Error(`${who} read: ${e}`)));
      await assertFails(setDoc(doc(db, STATE), state())).catch((e) => Promise.reject(new Error(`${who} write: ${e}`)));
      await assertFails(deleteDoc(doc(db, STATE))).catch((e) => Promise.reject(new Error(`${who} delete: ${e}`)));
    }
  });

  it('accepts the bounds: 10 award ids, 20 reads, earned 0 and 1000', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `id_${i}-${'x'.repeat(34)}`);
    const reads = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`book-${i}`, i]));
    await assertSucceeds(setDoc(doc(kid(), STATE), state({ recentAwardIds: ids, reads })));
    for (const earned of [0, 1000]) await assertSucceeds(setDoc(doc(kid(), STATE), state({ readingGemsToday: { date: utcDay(), earned } })));
  });

  it('refuses bad shapes', async () => {
    const today = (o: object) => ({ readingGemsToday: { date: utcDay(), earned: 4, ...o } });
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `a-${i}`);
    const bad: Record<string, Record<string, unknown>> = {
      'extra key': state({ extra: 1 }),
      'no reads': without(state(), 'reads'),
      'no readingGemsToday': without(state(), 'readingGemsToday'),
      'no recentAwardIds': without(state(), 'recentAwardIds'),
      'no updatedAt': without(state(), 'updatedAt'),
      'a client time': state({ updatedAt: Timestamp.fromMillis(5) }),
      'extra key today': state(today({ extra: 1 })),
      'no earned': state({ readingGemsToday: { date: utcDay() } }),
      'today not a map': state({ readingGemsToday: 4 }),
      'bad date': state(today({ date: '11/28/2026' })),
      'date not a string': state(today({ date: 20261128 })),
      'earned -1': state(today({ earned: -1 })),
      'earned 1001': state(today({ earned: 1001 })),
      'earned 1.5': state(today({ earned: 1.5 })),
      '21 reads': state({ reads: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`book-${i}`, 1])) }),
      'reads a list': state({ reads: [] }),
      '11 award ids': state({ recentAwardIds: ids(11) }),
      'award ids a map': state({ recentAwardIds: {} }),
      'a bad id at index 0': state({ recentAwardIds: ['no spaces', ...ids(9)] }),
      'a bad id at index 9': state({ recentAwardIds: [...ids(9), 'no spaces'] }),
      'an id of 41 characters': state({ recentAwardIds: ['x'.repeat(41)] }),
      'a number id': state({ recentAwardIds: [7] }),
    };
    for (const [name, data] of Object.entries(bad)) await assertFails(setDoc(doc(kid(), STATE), data)).catch((e) => Promise.reject(new Error(`${name}: ${e}`)));
  });
});

describe('reading/settings', () => {
  it('the parent writes and deletes it; the parent and the kid read it', async () => {
    await assertSucceeds(setDoc(doc(parent(), SETTINGS), settings()));
    await assertSucceeds(setDoc(doc(parent(), SETTINGS), settings({ fullRate: 1, halfRate: 1 })));
    await assertSucceeds(setDoc(doc(parent(), SETTINGS), settings({ fullRate: 300, halfRate: 300 })));
    await assertSucceeds(getDoc(doc(parent(), SETTINGS)));
    await assertSucceeds(getDoc(doc(kid(), SETTINGS)));
    await assertSucceeds(deleteDoc(doc(parent(), SETTINGS)));
  });

  it('is never written by the kid or a stranger, and a stranger cannot read it', async () => {
    await assertFails(setDoc(doc(kid(), SETTINGS), settings()));
    await seed(SETTINGS, { fullRate: 10, halfRate: 20, at: Timestamp.fromMillis(1) });
    await assertFails(updateDoc(doc(kid(), SETTINGS), { fullRate: 300 }));
    await assertFails(deleteDoc(doc(kid(), SETTINGS)));
    for (const [who, db] of Object.entries(strangers())) {
      await assertFails(getDoc(doc(db, SETTINGS))).catch((e) => Promise.reject(new Error(`${who} read: ${e}`)));
      await assertFails(setDoc(doc(db, SETTINGS), settings())).catch((e) => Promise.reject(new Error(`${who} write: ${e}`)));
      await assertFails(deleteDoc(doc(db, SETTINGS))).catch((e) => Promise.reject(new Error(`${who} delete: ${e}`)));
    }
  });

  it('refuses bad shapes', async () => {
    const bad = [
      settings({ fullRate: 0 }), settings({ fullRate: 101 }), settings({ halfRate: 301 }), settings({ fullRate: 1.5 }),
      settings({ halfRate: '100' }), settings({ extra: 1 }), without(settings(), 'at'), without(settings(), 'fullRate'),
      without(settings(), 'halfRate'), settings({ at: 5 }),
    ];
    for (const data of bad) await assertFails(setDoc(doc(parent(), SETTINGS), data));
  });
});

describe('readingSessions', () => {
  it('the kid creates and appends with access on; the parent deletes', async () => {
    await assertSucceeds(setDoc(doc(kid(), SESSION), session()));
    await assertSucceeds(updateDoc(doc(kid(), SESSION), { events: events(200), endedAt: 3_000 }));
    await assertSucceeds(getDoc(doc(kid(), SESSION)));
    await assertSucceeds(getDocs(collection(parent(), `${BASE}/readingSessions`)));
    await assertFails(deleteDoc(doc(kid(), SESSION)));
    await assertFails(setDoc(doc(parent(), `${BASE}/readingSessions/s-2`), session({ id: 's-2' })));
    await assertSucceeds(deleteDoc(doc(parent(), SESSION)));
  });

  it('only appends: startedAt is fixed and events never shrink', async () => {
    await seed(SESSION, session({ events: events(3) }));
    await assertFails(updateDoc(doc(kid(), SESSION), { startedAt: 1_001 }));
    await assertFails(updateDoc(doc(kid(), SESSION), { events: events(2) }));
    await assertSucceeds(updateDoc(doc(kid(), SESSION), { events: events(3) }));
  });

  it('refuses bad shapes and ids', async () => {
    const bad: Record<string, unknown>[] = [
      session({ events: events(201) }), session({ bookIds: Array.from({ length: 21 }, () => 'b') }), session({ id: 's-9' }),
      session({ extra: 1 }), without(session(), 'endedAt'), without(session(), 'events'), session({ events: {} }),
      session({ bookIds: 'b' }), session({ startedAt: 'now' }), session({ endedAt: 'now' }),
    ];
    for (const data of bad) await assertFails(setDoc(doc(kid(), SESSION), data));
    await assertFails(setDoc(doc(kid(), `${BASE}/readingSessions/${'x'.repeat(41)}`), session({ id: 'x'.repeat(41) })));
    await assertFails(setDoc(doc(kid(), `${BASE}/readingSessions/a b`), session({ id: 'a b' })));
  });

  it('is refused with access off or missing, and to every stranger', async () => {
    await seed(SESSION, session());
    for (const [who, db] of Object.entries(strangers())) {
      await assertFails(getDoc(doc(db, SESSION))).catch((e) => Promise.reject(new Error(`${who} read: ${e}`)));
      await assertFails(setDoc(doc(db, SESSION), session())).catch((e) => Promise.reject(new Error(`${who} write: ${e}`)));
      await assertFails(deleteDoc(doc(db, SESSION))).catch((e) => Promise.reject(new Error(`${who} delete: ${e}`)));
    }
    await access(false);
    await assertFails(updateDoc(doc(kid(), SESSION), { endedAt: 3_000 }));
    await env.withSecurityRulesDisabled(async (ctx) => deleteDoc(doc(ctx.firestore(), ACCESS)));
    await assertFails(updateDoc(doc(kid(), SESSION), { endedAt: 3_000 }));
  });
});

describe('every other reading doc', () => {
  it('stays closed with access on, and reading/ cannot be listed', async () => {
    const other = `${BASE}/reading/other`;
    await seed(other, { a: 1 });
    for (const db of [parent(), kid()]) {
      await assertFails(getDoc(doc(db, other)));
      await assertFails(setDoc(doc(db, other), { a: 2 }));
      await assertFails(setDoc(doc(db, other), state()));
      await assertFails(deleteDoc(doc(db, other)));
    }
    await assertFails(getDocs(collection(kid(), `${BASE}/reading`)));
  });
});
