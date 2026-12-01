// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { BOOKS } from '../content/books';
import { withHero } from '../content/hero';
import { LocalReadingRepo } from '../data/readingRepo';
import { createPlay } from './play';

// The player's name goes into a book's text and speech only. It reaches no log, event, card or storage key.
const NAME = 'Zebulon';

describe('{HERO} privacy', () => {
  it('writes the name nowhere while a {HERO} book is read to the end', async () => {
    const logs = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const book = BOOKS.find((b) => b.id === '04-the-big-red-bus')!;
    expect(book.pages.map((p) => withHero(p.tokens.map((t) => t.text).join(' '), NAME)).join(' ')).toContain(NAME);
    const repo = new LocalReadingRepo(localStorage);
    const play = await createPlay(repo, 'kid-1');
    const plan = play.plan(book);
    expect(plan.length).toBeGreaterThan(0);
    for (const p of plan) await play.pause(book.id, p.wordId, { outcome: 'firstTry', unpromptedError: false }, 900);
    await play.finish(book.id);
    const stored = Object.keys(localStorage).map((k) => `${k}=${localStorage.getItem(k)}`);
    const written = JSON.stringify([stored, await repo.loadCards('kid-1'), await repo.loadSessions('kid-1'), await repo.loadState('kid-1'), logs.flatMap((l) => l.mock.calls)]);
    expect(written.toLowerCase()).not.toContain(NAME.toLowerCase());
    logs.forEach((l) => l.mockRestore());
  });
});
