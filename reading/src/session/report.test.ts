import { describe, expect, it } from 'vitest';
import { report } from './report';
import type { ReadingSession, ReadingEvent } from '../engine/session';

// The grown-up page's numbers (plan D11). Made-up events.
const now = new Date(2026, 0, 5, 18).getTime();
const ev = (over: Partial<ReadingEvent>): ReadingEvent => ({ ts: now, bookId: 'b', wordId: 'w-hop', ladderStep: 1, promptToTapMs: 900, outcome: 'firstTry', gems: 2, ...over });
const sessions: ReadingSession[] = [{ id: 's', startedAt: now, endedAt: now, bookIds: ['b'], events: [
  ev({}),
  ev({ wordId: 'w-log', promptToTapMs: 5000 }),
  ev({ wordId: 'w-nap', outcome: 'afterHelp', promptToTapMs: 1000 }),
  ev({ wordId: 'w-run', outcome: 'afterTryAgain', promptToTapMs: 3000 }),
  ev({ wordId: 'w-box', ts: now - 86_400_000 }),
] }];

describe('the grown-up report', () => {
  it('counts books and rereads, first tries, brave starts and today’s first-try words', () => {
    expect(report(sessions, { 'book-a': 3, 'book-b': 1 }, now)).toEqual({
      books: 2, rereads: 2, firstTryShare: 60, braveShare: 60, todaysWords: ['hop', 'log'],
    });
  });
  it('shows no shares with no pauses', () => {
    expect(report([], {}, now)).toEqual({ books: 0, rereads: 0, firstTryShare: null, braveShare: null, todaysWords: [] });
  });
});
