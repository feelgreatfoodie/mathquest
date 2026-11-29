import {
  collection,
  deleteDoc,
  deleteField,
  FieldPath,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { applyDelta, GameDeltaError, purchaseTarget, type GameDelta } from '../engine/game';
import { buildGift } from '../game/gifting';
import { buildSale, sellingOn, withLockTimes } from '../game/selling';
import { creditCheckpoint } from '../engine/tripCheckpoint';
import { PAY_CHUNK, bonusFor, depositProblem, owedOf, rateOf, vaultOn, type VaultDeposit, type VaultPointer, type VaultStatus, type VaultTerm } from '../game/vault';
import { normalizeKid, sameInventory, splitGame, type CardMap, type CardState, type DeviceRecord, type Family, type GiftRecord, type Inventory, type Kid, type KidAvatar, type KidGame, type KidSettings, type PurchaseLog, type SessionLog } from '../engine/models';
import type { CampDoc } from '../game/overworld/camp';
import { REGION_IDS, type RegionId } from '../game/overworld/maps';
import type { WorldState } from '../game/overworld/worldState';
import type { GameModeId } from '../game/modes/types';
import { checkParentPin, setParentPin } from '../firebase';
import { READING_DEFAULT_CAPS, newId, type ReadingCaps, type ReadingSetup, type Repo } from './repo';

const BATCH_MAX = 450;

/**
 * Layout (all under the signed-in parent's uid, enforced by firestore.rules):
 *   families/{uid}
 *   families/{uid}/kids/{kidId}
 *   families/{uid}/kids/{kidId}/cards/{cardId}
 *   families/{uid}/kids/{kidId}/sessions/{sessionId}
 *   families/{uid}/kids/{kidId}/purchases/{purchaseId}   (parent reads; written only with a game change)
 *   families/{uid}/kids/{kidId}/world/main              (the Overworld save; the kid and the parent read and write it)
 *   families/{uid}/kids/{kidId}/gifts/{purchaseId}        (a gift received; created in the gift transaction, `seen` set once by the receiver)
 *   families/{uid}/kids/{kidId}/vault/{depositId}        (a deposit; created only with the gems it takes, paid only with the gems it gives)
 * Firestore's persistent cache makes every write work offline and sync later.
 */
export class FirestoreRepo implements Repo {
  readonly mode = 'firestore' as const;

  get parentKey(): string {
    return this.uid;
  }

  constructor(
    private db: Firestore,
    private uid: string,
  ) {}

  private family() {
    return doc(this.db, 'families', this.uid);
  }

  private kids() {
    return collection(this.db, 'families', this.uid, 'kids');
  }

  private cards(kidId: string) {
    return collection(this.db, 'families', this.uid, 'kids', kidId, 'cards');
  }

  private sessions(kidId: string) {
    return collection(this.db, 'families', this.uid, 'kids', kidId, 'sessions');
  }

  private gifts(kidId: string) {
    return collection(this.db, 'families', this.uid, 'kids', kidId, 'gifts');
  }

  private giftLocks(kidId: string) {
    return collection(this.db, 'families', this.uid, 'kids', kidId, 'giftLocks');
  }

  private vault(kidId: string) {
    return collection(this.db, 'families', this.uid, 'kids', kidId, 'vault');
  }

  private purchases(kidId: string) {
    return collection(this.db, 'families', this.uid, 'kids', kidId, 'purchases');
  }

  private readingCards(kidId: string) {
    return collection(this.db, 'families', this.uid, 'kids', kidId, 'readingCards');
  }

  private readingSessions(kidId: string) {
    return collection(this.db, 'families', this.uid, 'kids', kidId, 'readingSessions');
  }

  /** Reading Quest's docs under reading/: access (the off switch), state and settings. */
  private readingDocs(kidId: string) {
    return collection(this.db, 'families', this.uid, 'kids', kidId, 'reading');
  }

  async getFamily(): Promise<Family | null> {
    try {
      const snap = await getDoc(this.family());
      return snap.exists() ? (snap.data() as Family) : null;
    } catch (e) {
      // Rules refuse a family doc that still holds the old pinHash. That means a PIN exists and has not moved to the server yet:
      // the first right PIN moves it, and the app reads the doc again then.
      if ((e as { code?: string }).code === 'permission-denied') return { pinHash: null, hasPin: true, createdAt: 0 };
      throw e;
    }
  }

  async saveFamily(family: Family): Promise<void> {
    // A browser cannot write pinHash or hasPin (rules refuse it). The PIN goes through setParentPin.
    const { pinHash: _pinHash, hasPin: _hasPin, ...rest } = family;
    await setDoc(this.family(), rest, { merge: true });
  }

  checkParentPin(pin: string): Promise<boolean> {
    return checkParentPin(pin);
  }

  setParentPin(pin: string): Promise<void> {
    return setParentPin(pin);
  }

  async markTourSeen(): Promise<void> {
    await setDoc(this.family(), { tourSeen: true }, { merge: true });
  }

  async setSchoolMode(on: boolean): Promise<void> {
    await setDoc(this.family(), { schoolMode: on }, { merge: true });
  }

  async setGifting(on: boolean): Promise<void> {
    await setDoc(this.family(), { gifting: on }, { merge: true });
  }

  async setSelling(on: boolean): Promise<void> {
    await setDoc(this.family(), { selling: on }, { merge: true });
  }

  async getSelling(): Promise<boolean> {
    try {
      return sellingOn((await getDoc(this.family())).data() as Family | undefined);
    } catch {
      // A kid token cannot read the family doc. The rules still decide each sale.
      return true;
    }
  }

  async listDevices(): Promise<DeviceRecord[]> {
    const snap = await getDocs(collection(this.db, 'families', this.uid, 'devices'));
    return snap.docs
      .map((d) => {
        const x = d.data() as Partial<DeviceRecord>;
        return {
          id: d.id,
          label: typeof x.label === 'string' && x.label ? x.label : 'Browser',
          firstSeen: typeof x.firstSeen === 'number' ? x.firstSeen : 0,
          lastSeen: typeof x.lastSeen === 'number' ? x.lastSeen : 0,
          kids: Array.isArray(x.kids) ? x.kids.filter((k): k is string => typeof k === 'string') : [],
          revoked: x.revoked === true,
        };
      })
      .sort((a, b) => b.lastSeen - a.lastSeen);
  }

  async setDeviceRevoked(deviceId: string, revoked: boolean): Promise<void> {
    await updateDoc(doc(this.db, 'families', this.uid, 'devices', deviceId), { revoked });
  }

  async listKids(): Promise<Kid[]> {
    const snap = await getDocs(query(this.kids(), orderBy('createdAt')));
    return snap.docs.map((d) => normalizeKid(d.data() as Kid));
  }

  async getKid(kidId: string): Promise<Kid | null> {
    // The server first. The app keeps a live listener on the kid doc (the pause), and getDoc on a doc with a live listener answers
    // from that listener's copy, which can be one write behind a transaction that just committed (11-26: 63 gems shown, 53 stored).
    // Offline, the cached copy is the best there is.
    const ref = doc(this.kids(), kidId);
    const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
    return snap.exists() ? normalizeKid(snap.data() as Kid) : null;
  }

  async createKid(kid: Kid): Promise<void> {
    const ref = doc(this.kids(), kid.id);
    await runTransaction(this.db, async (tx) => {
      if ((await tx.get(ref)).exists()) throw new Error('That player already exists.');
      tx.set(ref, kid);
    });
  }

  async saveKidSettings(kidId: string, settings: KidSettings): Promise<void> {
    // Field-level: only the settings that differ from the stored ones are written, each as `settings.<name>`, and a name the
    // screen dropped is deleted. Nothing else in the map is sent, so a pause set from another phone since this copy was
    // read (or any other setting changed elsewhere) cannot be overwritten. `pause` is never part of this write.
    const ref = doc(this.kids(), kidId);
    await runTransaction(this.db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('That player was removed.');
      const stored = ((snap.data() as { settings?: Record<string, unknown> }).settings ?? {}) as Record<string, unknown>;
      const next = settings as unknown as Record<string, unknown>;
      const update: Record<string, unknown> = {};
      for (const [name, value] of Object.entries(next)) {
        if (name === 'pause' || value === undefined) continue;
        if (JSON.stringify(value) !== JSON.stringify(stored[name])) update[`settings.${name}`] = value;
      }
      for (const name of Object.keys(stored)) if (name !== 'pause' && (!(name in next) || next[name] === undefined)) update[`settings.${name}`] = deleteField();
      if (Object.keys(update).length) tx.update(ref, update);
    });
  }

  async setKidPause(kidIds: string[], pause: { until?: number } | null): Promise<void> {
    for (let i = 0; i < kidIds.length; i += BATCH_MAX) {
      const batch = writeBatch(this.db);
      for (const id of kidIds.slice(i, i + BATCH_MAX)) {
        batch.update(doc(this.kids(), id), {
          'settings.pause': pause ? { on: true, ...(pause.until !== undefined ? { until: pause.until } : {}), setAt: serverTimestamp() } : deleteField(),
        });
      }
      await batch.commit();
    }
  }

  async setKidAudio(kidId: string, audio: { voice?: 'on' | 'off' | 'kid'; sounds?: 'on' | 'off' }): Promise<void> {
    const update: Record<string, unknown> = {};
    if (audio.voice !== undefined) update['settings.voice'] = audio.voice;
    if (audio.sounds !== undefined) update['settings.sounds'] = audio.sounds;
    if (Object.keys(update).length) await updateDoc(doc(this.kids(), kidId), update);
  }

  async setKidLightningFloor(kidId: string, ms: number | null): Promise<void> {
    await updateDoc(doc(this.kids(), kidId), { 'settings.lightningFloorMs': ms === null ? deleteField() : ms });
  }

  async setKidFlags(kidId: string, flags: { hasPin?: boolean; avatar?: KidAvatar }): Promise<void> {
    const update: Record<string, unknown> = {};
    if (flags.hasPin !== undefined) update.hasPin = flags.hasPin;
    if (flags.avatar !== undefined) update.avatar = flags.avatar;
    if (Object.keys(update).length) await updateDoc(doc(this.kids(), kidId), update);
  }

  async applyGameDelta(kidId: string, delta: GameDelta, opts?: { session?: SessionLog; checkpoint?: boolean }): Promise<KidGame> {
    const ref = doc(this.kids(), kidId);
    const sessionRef = opts?.session ? doc(this.sessions(kidId), opts.session.id) : null;
    return runTransaction(this.db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('That player was removed.');
      const current = normalizeKid(snap.data() as Kid).game;
      if (sessionRef && opts?.session && opts.checkpoint) {
        // An Adventure checkpoint: the stored trip doc says how much XP was already credited. Read, credit the rest and merge, in this transaction.
        const sSnap = await tx.get(sessionRef);
        const cp = creditCheckpoint(sSnap.exists() ? (sSnap.data() as SessionLog) : null, opts.session, delta);
        if (!cp) return current;
        const after = applyDelta(current, cp.delta);
        tx.set(sessionRef, { ...cp.session, gems: cp.storedGems + (after.gems - current.gems) });
        tx.update(ref, { game: splitGame(after).game });
        return after;
      }
      // The log is written with the delta, so a stored log means this delta already landed.
      if (sessionRef && (await tx.get(sessionRef)).exists()) return current;
      let next = applyDelta(current, delta);
      // The log records the gems the transaction awarded (the throttle reads the stored count), not the screen's estimate.
      if (sessionRef && opts?.session) tx.set(sessionRef, { ...opts.session, gems: next.gems - current.gems });
      if (delta.purchase !== undefined) {
        // The log entry rides in the same transaction as the hero and the gems it records. The kid doc names it
        // (lastPurchaseId) so the rules can find it: a gem drop is legal only with that one entry.
        const id = newId();
        const entry: PurchaseLog = { id, ...purchaseTarget(delta.purchase), cost: current.gems - next.gems, at: Date.now() };
        tx.set(doc(this.purchases(kidId), id), entry);
        next = { ...next, lastPurchaseId: id };
      }
      // The shop fields go to the top-level inventory, never into game, and only when they changed: a run or a hero
      // buy writes game alone, the same shape an old bundle writes.
      const out = splitGame(next);
      const changed = !sameInventory(splitGame(current).inventory, out.inventory);
      if (changed) {
        // Field by field, so giftFrom and giftAt stay as stored: the rules hold both, and giftAt is a server Timestamp the app cannot write back.
        tx.update(ref, ...inventoryUpdate(out.inventory, splitGame(current).inventory), new FieldPath('game'), out.game);
      } else {
        tx.update(ref, { game: out.game });
      }
      return next;
    });
  }

  async vaultDeposit(kidId: string, amount: number, termDays: VaultTerm): Promise<KidGame> {
    const ref = doc(this.kids(), kidId);
    return runTransaction(this.db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('That player was removed.');
      const kid = normalizeKid(snap.data() as Kid);
      const pointer: VaultPointer = (snap.data() as Kid).vault ?? { active: 0 };
      if (!vaultOn(kid.settings)) throw new GameDeltaError('The vault is off.');
      const problem = depositProblem(amount, kid.game.gems, pointer.active);
      if (problem) throw new GameDeltaError(problem);
      const id = newId();
      const ratePer10 = rateOf(kid.settings, termDays);
      // createdAt is the server's time. No time from this device goes into the deposit.
      tx.set(doc(this.vault(kidId), id), { id, amount, termDays, ratePer10, bonus: bonusFor(amount, ratePer10), status: 'active', paidOut: 0, createdAt: serverTimestamp() });
      const next: KidGame = { ...kid.game, gems: kid.game.gems - amount };
      tx.update(ref, { game: splitGame(next).game, vault: { ...pointer, active: pointer.active + 1, lastId: id } });
      return next;
    });
  }

  async vaultPay(kidId: string, depositId: string, mode: 'collect' | 'break'): Promise<{ paid: number; done: boolean; game: KidGame }> {
    const ref = doc(this.kids(), kidId);
    const depRef = doc(this.vault(kidId), depositId);
    // One chunk per transaction. The transaction reads the deposit and the kid, then writes game.gems and paidOut together,
    // so a chunk lands once: a second client that read the same paidOut retries, reads the new one and pays the next chunk or nothing.
    return runTransaction(this.db, async (tx) => {
      const [snap, depSnap] = await Promise.all([tx.get(ref), tx.get(depRef)]);
      if (!snap.exists()) throw new Error('That player was removed.');
      if (!depSnap.exists()) throw new GameDeltaError('That deposit is not in the vault.');
      const dep = fromStored(depSnap.data());
      if (dep.status === 'collected' || dep.status === 'broken') return { paid: 0, done: true, game: normalizeKid(snap.data() as Kid).game };
      // An active deposit starts the payout the caller asked for. A payout in progress finishes as it started, whatever `mode` says.
      const closing = dep.status === 'active';
      const running: VaultStatus = closing ? (mode === 'break' ? 'breaking' : 'collecting') : dep.status;
      const owed = owedOf({ ...dep, status: running });
      const chunk = Math.min(PAY_CHUNK, owed);
      const last = chunk === owed;
      const status: VaultStatus = last ? (running === 'breaking' ? 'broken' : 'collected') : running;
      const kid = normalizeKid(snap.data() as Kid);
      const pointer: VaultPointer = (snap.data() as Kid).vault ?? { active: 0 };
      // The first chunk leaves `active`: the rules check the term against their own clock and createdAt (this code never does) and the pointer drops.
      tx.update(depRef, { paidOut: dep.paidOut + chunk, ...(status !== dep.status ? { status } : {}), ...(closing ? { collectedAt: serverTimestamp() } : {}) });
      const after: KidGame = { ...kid.game, gems: kid.game.gems + chunk };
      const game = splitGame(after).game;
      tx.update(ref, closing ? { game, vault: { ...pointer, active: pointer.active - 1, closedId: depositId } } : { game });
      return { paid: chunk, done: last, game: after };
    });
  }

  async listVault(kidId: string, max: number): Promise<VaultDeposit[]> {
    const snap = await getDocs(query(this.vault(kidId), orderBy('createdAt', 'desc'), limit(max)));
    return snap.docs.map((d) => fromStored(d.data()));
  }

  async giftItem(giverId: string, receiverId: string, itemId: string): Promise<KidGame> {
    const gRef = doc(this.kids(), giverId);
    const rRef = doc(this.kids(), receiverId);
    return runTransaction(this.db, async (tx) => {
      const [gSnap, rSnap] = await Promise.all([tx.get(gRef), tx.get(rRef)]);
      if (!gSnap.exists() || !rSnap.exists()) throw new Error('That player was removed.');
      // Both docs are read in the transaction, so a gift to a kid who just got the item (or a giver who just spent the gems) fails here, not in the rules.
      const w = buildGift(normalizeKid(gSnap.data() as Kid), normalizeKid(rSnap.data() as Kid), itemId, newId(), Date.now());
      // The five writes of one gift (firestore.rules: giftDropBacked, giftEntryOk, giftReceiveOk, giftDocOk, giftLockOk). The giver's kid doc names the purchases doc (lastPurchaseId).
      tx.set(doc(this.purchases(giverId), w.entry.id), w.entry);
      tx.update(gRef, { game: splitGame(w.giver).game });
      tx.set(doc(this.gifts(receiverId), w.gift.id), w.gift);
      // The fifth write: the lock doc a sale reads (firestore.rules giftLockOk). The server stamps `at`; a re-gift after a sale replaces it.
      tx.set(doc(this.giftLocks(receiverId), itemId), { itemId, giftId: w.gift.id, at: serverTimestamp() });
      // The receiver's side is written field by field: items and giftFrom as the build made them, and giftAt of this item stamped by the server
      // (the rules hold it equal to request.time, and the 7-day sale lock reads it). Equipped, goal and the other giftAt entries stay as stored.
      tx.update(
        rRef,
        new FieldPath('inventory', 'items'), w.receiver.items ?? [],
        new FieldPath('inventory', 'giftFrom'), w.receiver.giftFrom ?? {},
        new FieldPath('inventory', 'giftAt', itemId), serverTimestamp(),
      );
      return w.giver;
    });
  }

  async sellItem(kidId: string, itemId: string): Promise<KidGame> {
    const ref = doc(this.kids(), kidId);
    return runTransaction(this.db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('That player was removed.');
      const stored = snap.data() as Kid;
      // The gift lock doc holds the item when its notes are gone (firestore.rules saleLockOk), so the wait is read from it too.
      const lockSnap = await tx.get(doc(this.giftLocks(kidId), itemId));
      const kid = withLockTimes(normalizeKid(stored), lockSnap.exists() ? [lockSnap.data()] : []);
      // The sale record is created in the same batch as the kid doc change (firestore.rules saleBacked and saleEntryOk).
      const w = buildSale(kid, itemId, newId(), Date.now());
      tx.set(doc(this.purchases(kidId), w.entry.id), w.entry);
      // Only the fields a sale changes are written, by path: game.gems and game.lastPurchaseId (the rules hold `game` to those two, so a
      // stored field this build does not know is never touched), the owned list, the cleared slot and the sold item's gift notes.
      const args: unknown[] = [
        new FieldPath('game', 'gems'), w.game.gems,
        new FieldPath('game', 'lastPurchaseId'), w.entry.id,
        new FieldPath('inventory', 'items'), w.game.items ?? [],
      ];
      if (w.clearedSlot) args.push(new FieldPath('inventory', 'equipped', w.clearedSlot), deleteField());
      if (stored.inventory?.giftFrom && itemId in stored.inventory.giftFrom) args.push(new FieldPath('inventory', 'giftFrom', itemId), deleteField());
      if (stored.inventory?.giftAt && itemId in stored.inventory.giftAt) args.push(new FieldPath('inventory', 'giftAt', itemId), deleteField());
      tx.update(ref, ...(args as [FieldPath, unknown, ...unknown[]]));
      return w.game;
    });
  }

  async listSiblings(kidId: string): Promise<Kid[]> {
    const snap = await getDocs(this.kids());
    return snap.docs.map((d) => normalizeKid(d.data() as Kid)).filter((k) => k.id !== kidId).sort((a, b) => a.createdAt - b.createdAt);
  }

  async listGifts(kidId: string, max: number): Promise<GiftRecord[]> {
    const snap = await getDocs(query(this.gifts(kidId), orderBy('at', 'desc'), limit(max)));
    return snap.docs.map((d) => d.data() as GiftRecord);
  }

  async markGiftSeen(kidId: string, giftId: string): Promise<void> {
    await updateDoc(doc(this.gifts(kidId), giftId), { seen: true });
  }

  async listPurchases(kidId: string, max: number): Promise<PurchaseLog[]> {
    const snap = await getDocs(query(this.purchases(kidId), orderBy('at', 'desc'), limit(max)));
    return snap.docs.map((d) => d.data() as PurchaseLog);
  }

  watchKid(kidId: string, onKid: (kid: Kid | null, meta?: { live: boolean }) => void, opts?: { onError?: (e: Error) => void }): () => void {
    // The kid doc, plus the gift locks beside it: the shop reads "You can sell this in N days" from giftAt, or from the lock when the notes are gone.
    let kid: Kid | null = null;
    let live = false;
    let locks: unknown[] = [];
    let have = false;
    const emit = () => {
      if (!have) return;
      onKid(kid ? withLockTimes(kid, locks) : null, { live });
    };
    const offKid = onSnapshot(
      doc(this.kids(), kidId),
      (snap) => {
        kid = snap.exists() ? normalizeKid(snap.data() as Kid) : null;
        live = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
        have = true;
        emit();
      },
      (e) => opts?.onError?.(e),
    );
    // A failed lock read (rules from before the locks) leaves the notes as the only source; the kid doc still arrives.
    const offLocks = onSnapshot(this.giftLocks(kidId), (snap) => {
      locks = snap.docs.map((d) => d.data());
      emit();
    }, () => undefined);
    return () => {
      offKid();
      offLocks();
    };
  }

  async deleteKid(kidId: string): Promise<void> {
    // The rules close a list of reading/ (each of its docs has its own match), so those three are deleted by name.
    const batch = writeBatch(this.db);
    for (const id of ['access', 'state', 'settings']) batch.delete(doc(this.readingDocs(kidId), id));
    await batch.commit();
    for (const col of [this.cards(kidId), this.sessions(kidId), this.readingCards(kidId), this.readingSessions(kidId)]) {
      const snap = await getDocs(col);
      for (let i = 0; i < snap.docs.length; i += BATCH_MAX) {
        const batch = writeBatch(this.db);
        snap.docs.slice(i, i + BATCH_MAX).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(this.kids(), kidId));
  }

  async getReading(kidId: string): Promise<ReadingSetup> {
    const [access, settings] = await Promise.all([getDoc(doc(this.readingDocs(kidId), 'access')), getDoc(doc(this.readingDocs(kidId), 'settings'))]);
    return {
      on: access.data()?.on === true,
      fullRate: (settings.data()?.fullRate as number | undefined) ?? READING_DEFAULT_CAPS.fullRate,
      halfRate: (settings.data()?.halfRate as number | undefined) ?? READING_DEFAULT_CAPS.halfRate,
    };
  }

  async setReadingAccess(kidId: string, on: boolean): Promise<void> {
    await setDoc(doc(this.readingDocs(kidId), 'access'), { on, at: serverTimestamp() });
  }

  async setReadingCaps(kidId: string, caps: ReadingCaps): Promise<void> {
    await setDoc(doc(this.readingDocs(kidId), 'settings'), { fullRate: caps.fullRate, halfRate: caps.halfRate, at: serverTimestamp() });
  }

  async getKidFromServer(kidId: string): Promise<Kid | null> {
    // The server or nothing: the cached copy can be one write behind (see getKid), and a screen on resume must not go back.
    const snap = await getDocFromServer(doc(this.kids(), kidId));
    return snap.exists() ? normalizeKid(snap.data() as Kid) : null;
  }

  async loadCards(kidId: string): Promise<CardMap> {
    const snap = await getDocs(this.cards(kidId));
    const out: CardMap = {};
    snap.forEach((d) => {
      const c = d.data() as CardState;
      out[c.id] = c;
    });
    return out;
  }

  async saveCards(kidId: string, cards: CardState[]): Promise<void> {
    for (let i = 0; i < cards.length; i += BATCH_MAX) {
      const batch = writeBatch(this.db);
      cards.slice(i, i + BATCH_MAX).forEach((c) => batch.set(doc(this.cards(kidId), c.id), c));
      await batch.commit();
    }
  }

  async addSession(kidId: string, log: SessionLog): Promise<void> {
    await setDoc(doc(this.sessions(kidId), log.id), log);
  }

  async listSessions(kidId: string, max: number): Promise<SessionLog[]> {
    const snap = await getDocs(query(this.sessions(kidId), orderBy('startedAt', 'desc'), limit(max)));
    return snap.docs.map((d) => d.data() as SessionLog);
  }

  async loadWorld(kidId: string): Promise<WorldState | null> {
    const snap = await getDoc(doc(this.db, 'families', this.uid, 'kids', kidId, 'world', 'main'));
    return snap.exists() ? (snap.data() as WorldState) : null;
  }

  async saveWorld(kidId: string, world: WorldState): Promise<void> {
    await setDoc(doc(this.db, 'families', this.uid, 'kids', kidId, 'world', 'main'), world);
  }

  async loadCamp(kidId: string): Promise<unknown | null> {
    const snaps = await Promise.all(REGION_IDS.map((r) => getDoc(doc(this.db, 'families', this.uid, 'kids', kidId, 'world', `camp_${r}`))));
    const docs = snaps.filter((s) => s.exists()).map((s) => s.data() as { placed?: unknown; updatedAt?: unknown });
    if (!docs.length) return null;
    return {
      placed: docs.flatMap((d) => (Array.isArray(d.placed) ? d.placed : [])),
      version: 1,
      updatedAt: Math.max(0, ...docs.map((d) => (typeof d.updatedAt === 'number' ? d.updatedAt : 0))),
    };
  }

  async saveCamp(kidId: string, camp: CampDoc, region: RegionId): Promise<void> {
    await setDoc(doc(this.db, 'families', this.uid, 'kids', kidId, 'world', `camp_${region}`), {
      placed: camp.placed.filter((p) => p.region === region).map((p) => ({ region: p.region, kind: p.kind, x: p.x, y: p.y })),
      version: 1,
      updatedAt: camp.updatedAt,
    });
  }

  async setWorldLastMode(kidId: string, mode: GameModeId): Promise<void> {
    try {
      await updateDoc(doc(this.db, 'families', this.uid, 'kids', kidId, 'world', 'main'), { lastMode: mode });
    } catch {
      // No world doc yet (not-found): the pick stays on the device. Any other failure is a convenience that never blocks play.
    }
  }
}

/** A stored deposit as the app reads it: server timestamps become epoch ms. */
function fromStored(raw: Record<string, unknown>): VaultDeposit {
  const ms = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : typeof v === 'number' ? v : 0);
  return {
    id: String(raw.id),
    amount: Number(raw.amount),
    termDays: Number(raw.termDays) as VaultTerm,
    ratePer10: Number(raw.ratePer10),
    bonus: Number(raw.bonus),
    status: (['collecting', 'breaking', 'collected', 'broken'] as const).find((x) => x === raw.status) ?? 'active',
    paidOut: Number(raw.paidOut ?? 0),
    // A deposit just written has no server stamp yet in a cached read; it reads as now until the server fills it.
    createdAt: ms(raw.createdAt) || Date.now(),
    ...(raw.collectedAt ? { collectedAt: ms(raw.collectedAt) } : {}),
  };
}

/**
 * The inventory fields that changed, as path and value pairs for a transaction update. Items are always written; equipped and goal are
 * written when set and deleted when they were stored and are now empty. giftFrom and giftAt are never part of it.
 */
function inventoryUpdate(next: Inventory | undefined, prev: Inventory | undefined): [FieldPath, unknown, ...unknown[]] {
  const out: unknown[] = [new FieldPath('inventory', 'items'), next?.items ?? []];
  if (next?.equipped) out.push(new FieldPath('inventory', 'equipped'), next.equipped);
  else if (prev?.equipped) out.push(new FieldPath('inventory', 'equipped'), deleteField());
  if (next?.goal) out.push(new FieldPath('inventory', 'goal'), next.goal);
  else if (prev?.goal) out.push(new FieldPath('inventory', 'goal'), deleteField());
  return out as [FieldPath, unknown, ...unknown[]];
}
