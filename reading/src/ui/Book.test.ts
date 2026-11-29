// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOKS } from '../content/books';

// The page turn. A page that has been read turns by itself after 4.5 s, and "Next" turns it at once.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('../audio/narrator', () => ({ say: async () => undefined, stop: () => undefined, isMuted: () => false }));
vi.mock('./Art', () => ({ Art: () => null }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('turns a read page after 4.5 s and not at 4 s, and on a tap at once', async () => {
  const { act, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { Book } = await import('./Book');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => root.render(createElement(Book, { book: BOOKS[0]!, plan: [], hero: 'Pip', gems: 0, waiting: 0, onPause: () => undefined, onFinish: () => undefined, stepOf: () => 0 } as never)));
  const page = () => host.querySelector('[data-testid="page"]')!.getAttribute('data-page');
  const run = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  await run(4000);
  expect(page()).toBe('1');
  await run(600);
  expect(page()).toBe('2');
  await run(100);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Next page"]')!.click());
  expect(page()).toBe('3');
  await act(async () => root.unmount());
  host.remove();
});
describe('the same-page rule', () => {
  it('has no token before a planned pause that shows the same word', async () => {
    const { planPauses } = await import('../engine/pauses');
    const { newCard } = await import('../engine/cards');
    const { wordText } = await import('../content/books');
    const ids = BOOKS.flatMap((b) => b.pages.flatMap((p) => p.tokens.flatMap((t) => (t.wordId ? [t.wordId] : []))));
    const learned = Object.fromEntries(ids.map((w) => [w, { ...newCard(w, 0), ladderStep: 4 as const, learned: true, stats: { pauses: 9, firstTry: 9, afterTryAgain: 0, afterHelp: 0, noTap: 0 } }]));
    let planned = 0;
    for (const [deck, cards] of [['new', {}], ['learned', learned]] as const) {
      for (const book of BOOKS) {
        for (const sessionPauses of [0, 2]) {
          for (const p of planPauses(book.pages, cards, sessionPauses)) {
            planned++;
            const tokens = book.pages[p.page]!.tokens;
            const same = tokens.slice(0, p.token).filter((t) => t.wordId === p.wordId || wordText(t).toLowerCase() === wordText(tokens[p.token]!).toLowerCase());
            expect(same, `${deck} ${book.id} page ${p.page + 1}`).toEqual([]);
          }
        }
      }
    }
    expect(planned).toBeGreaterThan(10);
  });
});
