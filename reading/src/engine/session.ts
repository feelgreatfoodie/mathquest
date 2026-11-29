import type { Outcome } from './cards';
import { SESSION_BOOKS_MAX, SESSION_EVENTS_MAX, SESSION_HIDDEN_MS, type LadderStep } from './constants';
import { dayKey } from './dayKey';

// One readingSessions doc per app open (PDR 4.8, plan D7 ruling 11).

export interface ReadingEvent {
  ts: number;
  bookId: string;
  wordId: string;
  ladderStep: LadderStep;
  /** Null when there was no tap. */
  promptToTapMs: number | null;
  outcome: Outcome;
  /**
   * The gem TABLE value for the outcome, before the daily cap. The award may be paid later (offline queue), so the paid value
   * is unknown when the event is written.
   */
  gems: number;
}

export interface ReadingSession {
  id: string;
  startedAt: number;
  endedAt: number;
  bookIds: string[];
  events: ReadingEvent[];
}

/** True when the app open is over: another day, or hidden for 30 minutes. `hiddenAt` is when the app was last hidden. */
export function needsNewSession(startedAt: number, now: number, hiddenAt: number | null): boolean {
  return dayKey(startedAt) !== dayKey(now) || (hiddenAt !== null && now - hiddenAt >= SESSION_HIDDEN_MS);
}

/** The session with the event on it, or a new session when this one is full (200 events, or a 21st book). */
export function addEvent(session: ReadingSession | null, event: ReadingEvent, newId: () => string): ReadingSession {
  const full = session !== null && (session.events.length >= SESSION_EVENTS_MAX
    || (!session.bookIds.includes(event.bookId) && session.bookIds.length >= SESSION_BOOKS_MAX));
  if (session === null || full) return { id: newId(), startedAt: event.ts, endedAt: event.ts, bookIds: [event.bookId], events: [event] };
  return {
    ...session,
    endedAt: Math.max(session.endedAt, event.ts),
    bookIds: session.bookIds.includes(event.bookId) ? session.bookIds : [...session.bookIds, event.bookId],
    events: [...session.events, event],
  };
}
