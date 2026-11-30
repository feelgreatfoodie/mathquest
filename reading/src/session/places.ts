import { BOOKS, wordText, type Book } from '../content/books';
import type { Pause } from '../engine/pauses';
import { PAUSES_PER_BOOK } from '../engine/constants';

// Where a child left a book, kept on this device only, per kid and book. No React. No name is in it: it holds page numbers,
// the plan, book words and counts. Everything read back is checked against the book, and what does not fit is dropped.

export const PLACES_KEY = 'reading:v1:places';
const VERSION = 1;
export const GEMS_MAX = 100;
export const COUNT_MAX = 99;

export interface SavedPause {
  wrong: number;
  hints: number;
  unpromptedError: boolean;
}

export interface Place {
  page: number;
  plan: Pause[];
  /** The planned pages already answered. */
  answered: number[];
  /** The words the child tapped, for the end strip. */
  words: string[];
  /** The gems this reading had added. */
  gems: number;
  /** The open pause on `page`, if it had a wrong tap or a hint. */
  pause: SavedPause | null;
}

type Entries = Record<string, unknown>;

const isObject = (v: unknown): v is Entries => typeof v === 'object' && v !== null && !Array.isArray(v);
const within = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
const noDuplicate = (list: unknown[]) => new Set(list).size === list.length;

function planEntry(book: Book, v: unknown): Pause | null {
  if (!isObject(v) || !within(v.page, book.pages.length - 1)) return null;
  const tokens = book.pages[v.page]!.tokens;
  if (!within(v.token, tokens.length - 1)) return null;
  const token = tokens[v.token]!;
  return token.pausable && token.wordId && token.wordId === v.wordId ? { page: v.page, token: v.token, wordId: token.wordId } : null;
}

/** The place as this build knows it, with no other field, or null when any part does not fit the book. */
export function validate(bookId: string, value: unknown): Place | null {
  const book = BOOKS.find((b) => b.id === bookId);
  if (!book || !isObject(value)) return null;
  const { page, plan, answered, words, gems, pause } = value;
  if (!within(page, book.pages.length - 1) || !within(gems, GEMS_MAX)) return null;

  if (!Array.isArray(plan) || plan.length > PAUSES_PER_BOOK) return null;
  const entries = plan.map((v) => planEntry(book, v));
  if (!entries.every((e): e is Pause => e !== null)) return null;
  const planned = entries.map((e) => e.page);
  if (!noDuplicate(planned)) return null;

  if (!Array.isArray(answered) || !noDuplicate(answered) || !answered.every((p): p is number => planned.includes(p as number))) return null;

  const pausable = new Set(book.pages.flatMap((p) => p.tokens.filter((t) => t.pausable).map((t) => wordText(t).toLowerCase())));
  if (!Array.isArray(words) || words.length > PAUSES_PER_BOOK || !words.every((w): w is string => pausable.has(w as string))) return null;

  const base = { page, plan: entries, answered: [...answered], words: [...words], gems };
  if (pause === null) return { ...base, pause: null };
  if (!isObject(pause) || !planned.includes(page) || answered.includes(page)) return null;
  const { wrong, hints, unpromptedError } = pause;
  if (!within(wrong, COUNT_MAX) || !within(hints, COUNT_MAX) || typeof unpromptedError !== 'boolean') return null;
  return { ...base, pause: { wrong, hints, unpromptedError } };
}

/** Every kid's entries. A failed read, broken JSON or another version is an empty store, which the next put overwrites. */
function load(storage?: Storage): Record<string, Entries> {
  try {
    const data = JSON.parse((storage ?? localStorage).getItem(PLACES_KEY) ?? 'null') as unknown;
    return isObject(data) && data.v === VERSION && isObject(data.kids) ? (data.kids as Record<string, Entries>) : {};
  } catch {
    return {};
  }
}

/** False when the device did not take the write. */
function save(kids: Record<string, Entries>, storage?: Storage): boolean {
  try {
    (storage ?? localStorage).setItem(PLACES_KEY, JSON.stringify({ v: VERSION, kids }));
    return true;
  } catch {
    return false;
  }
}

const entryOf = (kids: Record<string, Entries>, kidId: string, bookId: string): unknown => {
  const books = kids[kidId];
  return isObject(books) ? books[bookId] : undefined;
};

/** Takes the entry out of `kids`. The other kids and books stay as they are. */
function remove(kids: Record<string, Entries>, kidId: string, bookId: string, storage?: Storage): boolean {
  delete kids[kidId]![bookId];
  return save(kids, storage);
}

export function read(kidId: string, bookId: string, storage?: Storage): Place | null {
  return validate(bookId, entryOf(load(storage), kidId, bookId));
}

/**
 * The place, removed from the device in the same step: it is used once, so a word answered after the reopening is not asked
 * and paid again from an old copy. Null when there is none, when it does not fit, or when it cannot be removed.
 */
export function take(kidId: string, bookId: string, storage?: Storage): Place | null {
  const kids = load(storage);
  const entry = entryOf(kids, kidId, bookId);
  if (entry === undefined) return null;
  const place = validate(bookId, entry);
  return remove(kids, kidId, bookId, storage) ? place : null;
}

export function put(kidId: string, bookId: string, place: Place, storage?: Storage): boolean {
  const kids = load(storage);
  const books = kids[kidId];
  kids[kidId] = { ...(isObject(books) ? books : {}), [bookId]: place };
  return save(kids, storage);
}

export function drop(kidId: string, bookId: string, storage?: Storage): void {
  const kids = load(storage);
  if (entryOf(kids, kidId, bookId) !== undefined) remove(kids, kidId, bookId, storage);
}

/** Gems paid after the book was left: added to its place if it is still stored. */
export function addGems(kidId: string, bookId: string, gems: number, storage?: Storage): void {
  const place = read(kidId, bookId, storage);
  if (place && gems > 0) put(kidId, bookId, { ...place, gems: Math.min(GEMS_MAX, place.gems + gems) }, storage);
}
