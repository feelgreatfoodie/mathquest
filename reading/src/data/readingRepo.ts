import { collection, doc, getDoc, getDocs, getDocsFromServer, increment, runTransaction, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore';
import type { ReadingCard } from '../engine/cards';
import { DEFAULT_CAPS } from '../engine/constants';
import { dayKey } from '../engine/dayKey';
import type { Caps } from '../engine/gems';
import type { ReadingSession } from '../engine/session';
import { EMPTY_STATE, pay, type Award, type StoredState } from './pay';

export type { Award } from './pay';
export type ReadingState = Pick<StoredState, 'reads'> & { today: StoredState['readingGemsToday'] };
export type ReadingCards = Record<string, ReadingCard>;

/** Reading's storage. Its only write on the kid doc is `award`: an increment of game.gems. */
export interface ReadingRepo {
  /** Pays one award and returns the gems it added: 0 when it was already paid or the day's cap leaves nothing. */
  award(kidId: string, award: Award): Promise<number>;
  /** Card and session writes resolve when the server has them. Offline the Firestore cache queues them: do not wait. */
  saveCard(kidId: string, card: ReadingCard): Promise<void>;
  /** Writes the session doc with all its events so far (it only ever grows). */
  appendEvents(kidId: string, session: ReadingSession): Promise<void>;
  /** The cards, from the server when it answers (so a second device's counters are seen), else from the cache. */
  loadCards(kidId: string): Promise<ReadingCards>;
  /**
   * Rewrites one card from what the server holds (null when it has none), in one step, and returns what was written.
   * `change` may run more than once. Throws when the server cannot be read or refuses the write.
   */
  updateCard(kidId: string, wordId: string, change: (server: ReadingCard | null) => ReadingCard): Promise<ReadingCard>;
  loadSessions(kidId: string): Promise<ReadingSession[]>;
  loadState(kidId: string): Promise<ReadingState>;
  loadSettings(kidId: string): Promise<Caps>;
}

const stateOf = (data: Partial<StoredState> | undefined): StoredState => ({ ...EMPTY_STATE, ...data });
const cardOf = (data: object): ReadingCard => {
  const { updatedAt: _stamp, ...card } = data as ReadingCard & { updatedAt?: unknown };
  return card;
};
const capsOf = (data: Partial<Caps> | undefined): Caps => ({ fullRate: data?.fullRate ?? DEFAULT_CAPS.fullRate, halfRate: data?.halfRate ?? DEFAULT_CAPS.halfRate });

export class FirestoreReadingRepo implements ReadingRepo {
  constructor(
    private db: Firestore,
    private familyUid: string,
    private now: () => number = Date.now,
  ) {}

  private kid(kidId: string) {
    return doc(this.db, 'families', this.familyUid, 'kids', kidId);
  }

  async award(kidId: string, award: Award): Promise<number> {
    const kidRef = this.kid(kidId);
    const stateRef = doc(kidRef, 'reading', 'state');
    const settingsRef = doc(kidRef, 'reading', 'settings');
    return runTransaction(this.db, async (tx) => {
      const [state, settings] = await Promise.all([tx.get(stateRef), tx.get(settingsRef)]);
      const stored = state.data() as StoredState | undefined;
      const paid = pay(stateOf(stored), award, capsOf(settings.data() as Caps | undefined), dayKey(this.now()));
      if (!paid) return 0;
      // The one field of the kid doc, by its path. `game` is never written whole: that would drop what this build does not know.
      if (paid.gems > 0) tx.update(kidRef, { 'game.gems': increment(paid.gems) });
      tx.set(stateRef, { ...paid.next, updatedAt: serverTimestamp() });
      return paid.gems;
    });
  }

  async saveCard(kidId: string, card: ReadingCard): Promise<void> {
    await setDoc(doc(this.kid(kidId), 'readingCards', card.wordId), { ...card, updatedAt: serverTimestamp() });
  }

  async appendEvents(kidId: string, session: ReadingSession): Promise<void> {
    await setDoc(doc(this.kid(kidId), 'readingSessions', session.id), session);
  }

  async loadCards(kidId: string): Promise<ReadingCards> {
    const cards = collection(this.kid(kidId), 'readingCards');
    const snap = await getDocsFromServer(cards).catch(() => getDocs(cards));
    return Object.fromEntries(snap.docs.map((d) => [d.id, cardOf(d.data())]));
  }

  // A transaction read: getDocFromServer would lay this device's queued writes over the server's card.
  async updateCard(kidId: string, wordId: string, change: (server: ReadingCard | null) => ReadingCard): Promise<ReadingCard> {
    const ref = doc(this.kid(kidId), 'readingCards', wordId);
    return runTransaction(this.db, async (tx) => {
      const snap = await tx.get(ref);
      const card = change(snap.exists() ? cardOf(snap.data()) : null);
      tx.set(ref, { ...card, updatedAt: serverTimestamp() });
      return card;
    });
  }

  async loadSessions(kidId: string): Promise<ReadingSession[]> {
    const snap = await getDocs(collection(this.kid(kidId), 'readingSessions'));
    return snap.docs.map((d) => d.data() as ReadingSession);
  }

  async loadState(kidId: string): Promise<ReadingState> {
    const snap = await getDoc(doc(this.kid(kidId), 'reading', 'state'));
    const s = stateOf(snap.data() as StoredState | undefined);
    return { today: s.readingGemsToday, reads: s.reads };
  }

  async loadSettings(kidId: string): Promise<Caps> {
    const snap = await getDoc(doc(this.kid(kidId), 'reading', 'settings'));
    return capsOf(snap.data() as Caps | undefined);
  }
}

/** Local mode (npm run dev:reading, CI Playwright): the same calls on localStorage, under reading:v1:{kidId}:*. */
export class LocalReadingRepo implements ReadingRepo {
  constructor(
    private storage: Storage = localStorage,
    private now: () => number = Date.now,
  ) {}

  private key(kidId: string, name: string): string {
    return `reading:v1:${kidId}:${name}`;
  }

  private read<T>(kidId: string, name: string, fallback: T): T {
    try {
      const raw = this.storage.getItem(this.key(kidId, name));
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  private write(kidId: string, name: string, value: unknown): void {
    this.storage.setItem(this.key(kidId, name), JSON.stringify(value));
  }

  /** Local mode's wallet: there is no kid doc. */
  gems(kidId: string): number {
    return this.read(kidId, 'gems', 0);
  }

  async award(kidId: string, award: Award): Promise<number> {
    // Local mode's offline: the browser's own flag, so a test can cut the connection.
    if (globalThis.navigator?.onLine === false) throw Object.assign(new Error('offline'), { code: 'unavailable' });
    const paid = pay(stateOf(this.read<StoredState | undefined>(kidId, 'state', undefined)), award, await this.loadSettings(kidId), dayKey(this.now()));
    if (!paid) return 0;
    this.write(kidId, 'gems', this.gems(kidId) + paid.gems);
    this.write(kidId, 'state', paid.next);
    return paid.gems;
  }

  async saveCard(kidId: string, card: ReadingCard): Promise<void> {
    this.write(kidId, 'cards', { ...(await this.loadCards(kidId)), [card.wordId]: card });
  }

  async appendEvents(kidId: string, session: ReadingSession): Promise<void> {
    this.write(kidId, `session:${session.id}`, session);
  }

  async loadCards(kidId: string): Promise<ReadingCards> {
    return this.read<ReadingCards>(kidId, 'cards', {});
  }

  async updateCard(kidId: string, wordId: string, change: (server: ReadingCard | null) => ReadingCard): Promise<ReadingCard> {
    const card = change((await this.loadCards(kidId))[wordId] ?? null);
    await this.saveCard(kidId, card);
    return card;
  }

  async loadSessions(kidId: string): Promise<ReadingSession[]> {
    const prefix = this.key(kidId, 'session:');
    const keys = Array.from({ length: this.storage.length }, (_, i) => this.storage.key(i)!).filter((k) => k.startsWith(prefix));
    return keys.map((k) => JSON.parse(this.storage.getItem(k)!) as ReadingSession);
  }

  async loadState(kidId: string): Promise<ReadingState> {
    const s = stateOf(this.read<StoredState | undefined>(kidId, 'state', undefined));
    return { today: s.readingGemsToday, reads: s.reads };
  }

  async loadSettings(kidId: string): Promise<Caps> {
    return capsOf(this.read<Caps | undefined>(kidId, 'settings', undefined));
  }
}
