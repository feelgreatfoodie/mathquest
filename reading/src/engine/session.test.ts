import { describe, expect, it } from 'vitest';
import { addEvent, needsNewSession, type ReadingEvent } from './session';

const T = new Date(2026, 0, 5, 12).getTime();
const event = (ts: number, bookId = 'book-a'): ReadingEvent => ({ ts, bookId, wordId: 'w-hop', ladderStep: 1, promptToTapMs: 900, outcome: 'firstTry', gems: 2 });
let n = 0;
const id = () => `s-${++n}`;

describe('reading sessions', () => {
  it('starts a doc with the first event and appends to it', () => {
    n = 0;
    let s = addEvent(null, event(T), id);
    s = addEvent(s, event(T + 5000, 'book-b'), id);
    s = addEvent(s, event(T + 6000), id);
    expect(s).toMatchObject({ id: 's-1', startedAt: T, endedAt: T + 6000, bookIds: ['book-a', 'book-b'] });
    expect(s.events).toHaveLength(3);
  });

  it('starts a new doc at 200 events', () => {
    n = 0;
    let s = addEvent(null, event(T), id);
    for (let i = 1; i < 200; i++) s = addEvent(s, event(T + i), id);
    expect([s.id, s.events.length]).toEqual(['s-1', 200]);
    s = addEvent(s, event(T + 200), id);
    expect([s.id, s.events.length, s.startedAt]).toEqual(['s-2', 1, T + 200]);
  });

  it('ends on a new day or after 30 minutes hidden', () => {
    expect(needsNewSession(T, T + 60_000, null)).toBe(false);
    expect(needsNewSession(T, T + 24 * 3_600_000, null)).toBe(true);
    expect(needsNewSession(T, T + 3_600_000, T + 3_600_000 - 29 * 60_000)).toBe(false);
    expect(needsNewSession(T, T + 3_600_000, T + 3_600_000 - 30 * 60_000)).toBe(true);
  });

  it('starts a new doc rather than a 21st book', () => {
    n = 0;
    let s = addEvent(null, event(T, 'b-0'), id);
    for (let i = 1; i < 20; i++) s = addEvent(s, event(T + i, `b-${i}`), id);
    expect(addEvent(s, event(T + 30, 'b-20'), id).id).toBe('s-2');
  });
});
