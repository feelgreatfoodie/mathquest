import { describe, expect, it } from 'vitest';
import { BOOKS, wordText } from '../content/books';
import { PLACES_KEY, addGems, drop, put, read, take, type Place } from './places';

// Where a child left a book, on this device only.

const KID = 'kid-a';
const OTHER = 'kid-b';
const REX = '01-rex-can-hop';
const MAX = '02-max-can-kick';

function memory(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[PLACES_KEY, initial]]);
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  } as unknown as Storage & { data: Map<string, string> };
}
const raw = (s: Storage) => s.getItem(PLACES_KEY);

/** "Rex can run." on page 3, "hop." on page 4. Page 3 is answered, page 4 has an open pause. */
const good = (): Place => ({
  page: 3,
  plan: [{ page: 2, token: 2, wordId: 'w-run' }, { page: 3, token: 2, wordId: 'w-hop' }],
  answered: [2],
  words: ['run'],
  gems: 1,
  pause: { wrong: 1, hints: 2, unpromptedError: true },
});
const stored = (place: unknown, v = 1) => JSON.stringify({ v, kids: { [KID]: { [REX]: place } } });

describe('a place', () => {
  it('is put under reading:v1:places with its version, read, and taken once', () => {
    const s = memory();
    expect(PLACES_KEY).toBe('reading:v1:places');
    expect(put(KID, REX, good(), s)).toBe(true);
    expect(JSON.parse(raw(s)!)).toEqual({ v: 1, kids: { [KID]: { [REX]: good() } } });
    expect(read(KID, REX, s)).toEqual(good());
    expect(take(KID, REX, s)).toEqual(good());
    expect(take(KID, REX, s)).toBeNull();
    expect(raw(s)).not.toContain('w-run');
  });

  it('is valid at its edges: no pause, nothing answered, 0 gems and 100, counts of 99', () => {
    const edges: Place[] = [
      { ...good(), pause: null, answered: [], words: [], gems: 0 },
      { ...good(), words: Array(5).fill('run'), gems: 100, pause: { wrong: 99, hints: 99, unpromptedError: false } },
      { ...good(), page: 0, plan: [], answered: [], words: [], pause: null },
      { ...good(), page: 5, pause: null },
    ];
    for (const place of edges) expect(take(KID, REX, memory(stored(place)))).toEqual(place);
  });

  const g = good();
  const [run, hop] = g.plan as [Place['plan'][number], Place['plan'][number]];
  const bad: [string, unknown][] = [
    ['not an object', 7],
    ['null', null],
    ['a page past the book', { ...g, page: 6, pause: null }],
    ['a page below 0', { ...g, page: -1, pause: null }],
    ['a page that is no integer', { ...g, page: 1.5, pause: null }],
    ['a plan that is no list', { ...g, plan: {} }],
    ['a plan entry that is no object', { ...g, plan: [run, 3] }],
    ['a planned page past the book', { ...g, plan: [run, { ...hop, page: 9 }], pause: null }],
    ['a planned token past the page', { ...g, plan: [run, { ...hop, token: 9 }] }],
    ['a planned token that is not pausable', { ...g, plan: [run, { ...hop, token: 0 }] }],
    ['a planned token that is another word', { ...g, plan: [run, { ...hop, wordId: 'w-run' }] }],
    ['two entries on one page', { ...g, plan: [run, run, hop] }],
    ['answered that is no list', { ...g, answered: 2 }],
    ['an answered page with no pause planned', { ...g, answered: [1] }],
    ['an answered page twice', { ...g, answered: [2, 2] }],
    ['words that are no list', { ...g, words: 'run' }],
    ['a word the book never pauses on', { ...g, words: ['rex'] }],
    ['a word that is no string', { ...g, words: [3] }],
    ['one word more than a book has pauses', { ...g, words: Array(6).fill('run') }],
    ['gems below 0', { ...g, gems: -1 }],
    ['gems over 100', { ...g, gems: 101 }],
    ['gems that are no integer', { ...g, gems: 0.5 }],
    ['gems as text', { ...g, gems: '1' }],
    ['a pause that is no object', { ...g, pause: 'again' }],
    ['no pause field', { ...g, pause: undefined }],
    ['wrong over 99', { ...g, pause: { ...g.pause, wrong: 100 } }],
    ['wrong below 0', { ...g, pause: { ...g.pause, wrong: -1 } }],
    ['hints that are no integer', { ...g, pause: { ...g.pause, hints: 1.5 } }],
    ['hints over 99', { ...g, pause: { ...g.pause, hints: 100 } }],
    ['unpromptedError that is no boolean', { ...g, pause: { ...g.pause, unpromptedError: 1 } }],
    ['a pause on a page with none planned', { ...g, page: 1 }],
    ['a pause on an answered page', { ...g, answered: [2, 3] }],
  ];
  it.each(bad)('with %s is dropped', (_name, place) => {
    const s = memory(stored(place));
    expect(take(KID, REX, s)).toBeNull();
    expect(JSON.parse(raw(s)!).kids[KID]?.[REX]).toBeUndefined();
  });

  it('of a book that does not exist is dropped', () => {
    const s = memory(JSON.stringify({ v: 1, kids: { [KID]: { '77-gone': good() } } }));
    expect(take(KID, '77-gone', s)).toBeNull();
  });

  it('keeps no field it does not know', () => {
    const place = { ...good(), hero: 'Zed', plan: good().plan.map((p) => ({ ...p, name: 'Zed' })), pause: { ...good().pause, who: 'Zed' } };
    expect(take(KID, REX, memory(stored(place)))).toEqual(good());
  });
});

describe('kids and books', () => {
  it('keeps 2 kids and 2 books apart', () => {
    const s = memory();
    const other = { ...good(), gems: 7 };
    const second: Place = { page: 1, plan: [{ page: 1, token: 2, wordId: 'w-run' }], answered: [], words: [], gems: 0, pause: null };
    put(KID, REX, good(), s);
    put(OTHER, REX, other, s);
    put(KID, MAX, second, s);
    expect(take(KID, REX, s)).toEqual(good());
    expect(read(OTHER, REX, s)).toEqual(other);
    expect(read(KID, MAX, s)).toEqual(second);
    drop(OTHER, REX, s);
    expect(read(OTHER, REX, s)).toBeNull();
    expect(read(KID, MAX, s)).toEqual(second);
  });

  it('loses only the bad entry', () => {
    const s = memory(JSON.stringify({ v: 1, kids: { [KID]: { [REX]: { page: 'x' }, [MAX]: 4 }, [OTHER]: { [REX]: good() } } }));
    expect(take(KID, REX, s)).toBeNull();
    expect(read(OTHER, REX, s)).toEqual(good());
    expect(JSON.parse(raw(s)!).kids[KID][MAX]).toBe(4);
  });

  it('adds gems to a stored place, up to 100, and to nothing when there is none', () => {
    const s = memory();
    addGems(KID, REX, 1, s);
    expect(raw(s)).toBeNull();
    put(KID, REX, good(), s);
    addGems(OTHER, REX, 5, s);
    addGems(KID, MAX, 5, s);
    addGems(KID, REX, 1, s);
    expect(read(KID, REX, s)!.gems).toBe(2);
    addGems(KID, REX, 500, s);
    expect(read(KID, REX, s)!.gems).toBe(100);
  });
});

describe('storage that fails', () => {
  it.each(['{', '[]', '7', 'null', '{"v":1}', '{"v":1,"kids":7}', stored(good(), 2)])('reads %s as empty, and the next put overwrites it', (text) => {
    const s = memory(text);
    expect(take(KID, REX, s)).toBeNull();
    expect(raw(s)).toBe(text);
    expect(put(KID, REX, good(), s)).toBe(true);
    expect(read(KID, REX, s)).toEqual(good());
  });

  it('survives a read that throws', () => {
    const s = memory();
    s.getItem = () => {
      throw new Error('blocked');
    };
    expect(take(KID, REX, s)).toBeNull();
    expect(() => drop(KID, REX, s)).not.toThrow();
    expect(() => addGems(KID, REX, 1, s)).not.toThrow();
  });

  it('says false when a write throws, and changes nothing', () => {
    const s = memory(stored(good()));
    s.setItem = () => {
      throw new Error('full');
    };
    expect(put(KID, MAX, { ...good(), plan: [], answered: [], words: [], pause: null }, s)).toBe(false);
    expect(() => drop(KID, REX, s)).not.toThrow();
    expect(raw(s)).toBe(stored(good()));
  });

  // A place that cannot be removed would be read again, and pay its words again (I1).
  it('gives no place that it cannot take off the disk', () => {
    const s = memory(stored(good()));
    s.setItem = () => {
      throw new Error('full');
    };
    expect(take(KID, REX, s)).toBeNull();
  });

  it('survives a browser with no localStorage at all', () => {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new Error('SecurityError'); } });
    try {
      expect(take(KID, REX)).toBeNull();
      expect(put(KID, REX, good())).toBe(false);
    } finally {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });
});

// The place holds the words tapped. The player's name is in the books only as {HERO}, which is never a pause.
describe('no name in the store', () => {
  it('has no book that pauses on {HERO}', () => {
    for (const book of BOOKS) for (const page of book.pages) for (const t of page.tokens) if (t.text.includes('{HERO}')) expect([book.id, t.pausable ?? false]).toEqual([book.id, false]);
  });

  it('drops a place whose words hold a display name', () => {
    expect(take(KID, REX, memory(stored({ ...good(), words: ['zed'] })))).toBeNull();
    expect(BOOKS.flatMap((b) => b.pages.flatMap((p) => p.tokens.map((t) => wordText(t))))).not.toContain('Zed');
  });
});
