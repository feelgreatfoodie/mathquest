import { dayKey } from '../engine/dayKey';
import type { ReadingSession } from '../engine/session';

/** An unprompted tap within this long is a brave start. */
const BRAVE_MS = 4000;

export function report(sessions: readonly ReadingSession[], reads: Record<string, number>, now: number) {
  const events = sessions.flatMap((s) => s.events);
  const share = (n: number) => (events.length ? Math.round((n / events.length) * 100) : null);
  const times = Object.values(reads);
  return {
    books: times.length,
    rereads: times.reduce((n, t) => n + t - 1, 0),
    firstTryShare: share(events.filter((e) => e.outcome === 'firstTry').length),
    // Unprompted: tapped before any help.
    braveShare: share(events.filter((e) => (e.outcome === 'firstTry' || e.outcome === 'afterTryAgain') && e.promptToTapMs !== null && e.promptToTapMs <= BRAVE_MS).length),
    todaysWords: [...new Set(events.filter((e) => e.outcome === 'firstTry' && dayKey(e.ts) === dayKey(now)).map((e) => e.wordId.slice(2)))].sort(),
  };
}
