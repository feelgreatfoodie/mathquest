import { PENDING_AWARDS_MAX } from '../engine/constants';
import type { Award } from './pay';
import type { ReadingRepo } from './readingRepo';

// Gems that wait for the server (plan D8, ruling 2). A gem transaction needs the server, so every award goes through here:
// kept on the device, paid in order, one transaction each. Each keeps its id, so it pays once.

const KEY = 'reading:v1:pendingAwards';

interface Pending {
  kidId: string;
  award: Award;
}

/** After this many refusals an award is stepped over for the rest of the app open (plan D3, addendum N2). */
const DENIALS = 3;

export interface DenialHooks {
  /** reading/access read from the server, no cache (plan D3). Rejects when it cannot be read. */
  accessOn?: () => Promise<boolean>;
  /** Access is off: the app shows the locked screen. */
  onOff?: () => void;
}

export function createAwardQueue(repo: Pick<ReadingRepo, 'award'>, storage: Storage = localStorage, hooks: DenialHooks = {}) {
  /** Refusals per award, this app open. */
  const denials = new Map<string, number>();
  const key = (p: Pending) => `${p.kidId} ${p.award.id}`;
  const load = (): Pending[] => {
    try {
      const list = JSON.parse(storage.getItem(KEY) ?? '[]') as unknown;
      return Array.isArray(list) ? (list as Pending[]) : [];
    } catch {
      return [];
    }
  };
  const save = (list: Pending[]) => storage.setItem(KEY, JSON.stringify(list));
  let running: Promise<number> | null = null;

  const drain = async (kidId: string): Promise<number> => {
    let total = 0;
    for (;;) {
      const head = load().find((p) => p.kidId === kidId && (denials.get(key(p)) ?? 0) < DENIALS);
      if (!head) return total;
      const drop = () => save(load().filter((p) => !(p.kidId === kidId && p.award.id === head.award.id)));
      try {
        total += await repo.award(kidId, head.award);
      } catch (e) {
        const code = (e as { code?: string }).code;
        // A refusal is not proof that Reading is off (a rules bug or a revoked device gives the same error).
        if (code === 'permission-denied') {
          if (await (hooks.accessOn?.() ?? Promise.resolve(true)).then((on) => !on, () => false)) {
            drop();
            hooks.onOff?.();
            return total;
          }
          denials.set(key(head), (denials.get(key(head)) ?? 0) + 1);
        }
        // It stays first in line, so the order holds. The next flush tries again.
        console.warn('reading: an award is waiting', code ?? (e as Error).message);
        return total;
      }
      // Read again: an award may have been added while this one was being paid.
      drop();
    }
  };

  return {
    /**
     * Queues an award. False when 100 of this kid's awards already wait: the new one is refused and none is dropped to make
     * room. The limit is per kid, so one kid's full queue costs another no gems. True otherwise (an award of nothing is not kept).
     */
    // Two tabs would share this list: the ids stop a double pay, and an add can be lost when both write at once. Reading runs
    // as one home-screen app on one device, so there is no lock (addendum N4).
    add(kidId: string, award: Award): boolean {
      if (award.base <= 0) return true;
      const list = load();
      if (list.filter((p) => p.kidId === kidId).length >= PENDING_AWARDS_MAX) {
        console.warn(`reading: ${PENDING_AWARDS_MAX} awards are waiting, so a new one was refused`);
        return false;
      }
      save([...list, { kidId, award }]);
      return true;
    },
    /** Pays this kid's waiting awards, oldest first, until one fails. Returns the gems the server added. */
    flush: function flush(kidId: string): Promise<number> {
      // One drain at a time. A call during one drains again after it, so an award queued as it ended is not left behind.
      if (running) return running.then(() => flush(kidId));
      running = drain(kidId).finally(() => (running = null));
      return running;
    },
    /** The gems still waiting, before any cap: the "+n waiting" badge. */
    waiting(kidId: string): number {
      return load().filter((p) => p.kidId === kidId).reduce((sum, p) => sum + p.award.base, 0);
    },
  };
}
