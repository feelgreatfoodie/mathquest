// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOKS, type Book as BookData } from '../content/books';

// The page turn. A page that has been read turns by itself after 4.5 s, and "Next" turns it at once.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// The voice ends at once, unless a test holds it: then each line waits in `lines` until the test ends it.
const voice = vi.hoisted(() => ({ held: false, lines: [] as (() => void)[] }));
vi.mock('../audio/narrator', () => ({
  say: () => (voice.held ? new Promise<void>((r) => voice.lines.push(r)) : Promise.resolve()),
  stop: () => undefined,
  isMuted: () => false,
}));
// The real page art, with a probe: `renders` has the file of every render of Art, `frames` whether each committed frame of
// an Art held a drawing.
const probe = vi.hoisted(() => ({ renders: [] as string[], frames: [] as boolean[] }));
vi.mock('./Art', async (original) => {
  const real = await original<typeof import('./Art')>();
  const { createElement, useLayoutEffect } = await import('react');
  return {
    ...real,
    Art: (props: { file: string }) => {
      probe.renders.push(props.file);
      useLayoutEffect(() => void probe.frames.push(Boolean(document.querySelector('[data-testid="page-art"] [data-art]'))));
      return createElement(real.Art, props);
    },
  };
});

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

describe('the covered drawing', () => {
  let net: 'up' | 'down' = 'up';
  let fetched: string[] = [];
  let n = 0;
  let close: () => Promise<void> = async () => undefined;

  beforeEach(() => {
    net = 'up';
    fetched = [];
    voice.held = true;
    voice.lines.length = 0;
    probe.renders.length = 0;
    probe.frames.length = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url);
      if (net === 'down') throw new TypeError('offline');
      return { ok: true, text: async () => `<svg data-art="${url.slice('/art/'.length)}"></svg>`, json: async () => ({ r: 'r.mp3' }) };
    });
    vi.stubGlobal('Audio', class { play() { return Promise.resolve(); } pause() {} });
  });
  afterEach(async () => {
    await close();
    voice.held = false;
    vi.unstubAllGlobals();
  });

  /** Book 1 from its page 3 ("Rex can run.", "hop.", "log."), with file names no other test has loaded. Page 1 has the stop. */
  async function open(plan = [{ page: 0, token: 2, wordId: 'w-run' }]) {
    const { act, createElement, Profiler } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { Book } = await import('./Book');
    n++;
    /** For each commit that holds a page: whether it has the cover, and whether it has a drawing. */
    const commits: [boolean, boolean][] = [];
    const committed = () => {
      if (!host.querySelector('[data-testid="page"]')) return;
      commits.push([Boolean(host.querySelector('[data-testid="art-cover"]')), Boolean(host.querySelector('[data-testid="page-art"] [data-art]'))]);
    };
    const pages = BOOKS[0]!.pages.slice(2).map((p, i) => ({ ...p, art: `t${n}-${i + 1}.svg` }));
    const book: BookData = { ...BOOKS[0]!, pages };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const draw = (key: number) =>
      act(async () =>
        root.render(createElement(Profiler, { id: 'book', onRender: committed }, createElement(Book, { key, book, plan, hero: 'Pip', gems: 0, waiting: 0, onPause: () => undefined, onFinish: () => undefined }))),
      );
    const run = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    const click = (selector: string) => act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
    close = async () => {
      close = async () => undefined;
      await act(async () => root.unmount());
      host.remove();
    };
    await draw(1);
    await run(0);
    const files = pages.map((p) => p.art);
    return {
      host,
      commits,
      files,
      draw,
      run,
      click,
      /** The narrator ends the line it is saying. */
      said: async () => {
        await act(async () => voice.lines.shift()!());
        await run(0);
      },
      covered: () => Boolean(host.querySelector('.page-art [data-testid="art-cover"]')),
      drawing: () => host.querySelector('[data-testid="page-art"] [data-art]')?.getAttribute('data-art') ?? null,
      /** Right now the stop page's drawing is nowhere: not as an SVG, not as a file name, and Art never rendered it. */
      hidden: () => !host.querySelector('[data-art], .art') && !host.innerHTML.includes(files[0]!) && !probe.renders.includes(files[0]!),
      phase: () => host.querySelector('[data-testid="pause"]')?.getAttribute('data-phase') ?? null,
      right: () => click('[data-word="run"]'),
      wrong: () => click('[data-testid="choice"]:not([data-word="run"])'),
    };
  }

  it('covers a page with a stop: a "?" that is hidden from readers, and no drawing', async () => {
    const p = await open();
    expect([p.covered(), p.hidden()]).toEqual([true, true]);
    const cover = p.host.querySelector('[data-testid="art-cover"]')!;
    expect([cover.getAttribute('aria-hidden'), cover.textContent, cover.getAttributeNames().sort()]).toEqual(['true', '?', ['aria-hidden', 'class', 'data-testid']]);
  });

  it('shows the drawing in the first frame after the pause closes, with the pop, until the page turns', async () => {
    const p = await open();
    await p.said();
    expect([p.phase(), p.hidden()]).toEqual(['ask', true]);
    // Nothing more can load: the drawing must be the one fetched while the page was covered.
    vi.stubGlobal('fetch', () => new Promise(() => undefined));
    probe.frames.length = 0;
    await p.right();
    await p.run(1300);
    expect(p.phase()).toBeNull();
    expect(probe.frames[0]).toBe(true);
    expect([p.covered(), p.drawing()]).toEqual([false, p.files[0]]);
    expect(p.host.querySelector('[data-testid="page-art"]')!.classList.contains('reveal')).toBe(true);
    await p.said();
    await p.run(4000);
    expect(p.drawing()).toBe(p.files[0]);
  });

  it('shows a page without a planned stop at once, with no pop', async () => {
    const p = await open([]);
    expect([p.covered(), p.drawing()]).toEqual([false, p.files[0]]);
    expect(p.host.querySelector('[data-testid="page-art"]')!.classList.contains('reveal')).toBe(false);
  });

  it('keeps it covered through a wrong tap, 1 and 2 hints', async () => {
    const p = await open();
    await p.said();
    await p.wrong();
    expect([p.phase(), p.hidden()]).toEqual(['dim', true]);
    await p.run(31_000);
    await p.click('[aria-label="Hint"]');
    await p.run(5000);
    expect(p.hidden()).toBe(true);
    await p.click('[aria-label="Hint"]');
    await p.run(5000);
    expect([p.phase(), p.hidden()]).toEqual(['again', true]);
  });

  it('keeps it covered on "Again" while the stop is open, and shows it on "Again" after', async () => {
    const p = await open();
    const again = '[aria-label^="Read the page again"]';
    await p.click(again);
    expect([p.covered(), p.hidden()]).toEqual([true, true]);
    voice.lines.shift();
    await p.said();
    await p.right();
    await p.run(1300);
    await p.click(again);
    expect([p.covered(), p.drawing()]).toEqual([false, p.files[0]]);
  });

  it('covers again in a new reading', async () => {
    const p = await open();
    await p.said();
    await p.right();
    await p.run(1300);
    expect(p.drawing()).toBe(p.files[0]);
    await p.draw(2);
    expect([p.covered(), p.drawing()]).toEqual([true, null]);
  });

  it('never renders a covered page’s drawing on a page turn', async () => {
    const p = await open([{ page: 1, token: 2, wordId: 'w-hop' }]);
    await p.said();
    expect(p.drawing()).toBe(p.files[0]);
    await p.click('[aria-label="Next page"]');
    await p.run(0);
    expect(p.host.querySelector('[data-testid="page"]')!.getAttribute('data-page')).toBe('2');
    expect([p.covered(), p.drawing()]).toEqual([true, null]);
    expect(probe.renders.filter((f) => f === p.files[1])).toEqual([]);
  });

  it('fetches the covered drawing once, and if that fails, loads it at the reveal', async () => {
    net = 'down';
    const p = await open();
    expect(fetched).toEqual([`/art/${p.files[0]}`]);
    net = 'up';
    await p.said();
    await p.right();
    await p.run(1300);
    expect(p.drawing()).toBe(p.files[0]);
  });

  it('stays covered after a wrong tap and a hint, and a cold cache on a slow device still has the SVG in the first revealed frame', async () => {
    // A fresh module map, and a fetch that takes 50 ms.
    vi.resetModules();
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      await new Promise((r) => setTimeout(r, 50));
      return { ok: true, text: async () => `<svg data-art="${url.slice('/art/'.length)}"></svg>`, json: async () => ({ r: 'r.mp3' }) };
    });
    const p = await open();
    // Started when the covered page opened, before the narrator reached the word.
    expect([p.covered(), asked]).toEqual([true, [`/art/${p.files[0]}`]]);
    await p.run(100);
    await p.said();
    await p.wrong();
    expect([p.phase(), p.hidden()]).toEqual(['dim', true]);
    await p.run(31_000);
    await p.click('[aria-label="Hint"]');
    await p.run(5000);
    expect([p.phase(), p.hidden()]).toEqual(['again', true]);
    probe.frames.length = 0;
    await p.right();
    await p.run(1300);
    expect(p.phase()).toBeNull();
    expect(probe.frames[0]).toBe(true);
    expect(p.drawing()).toBe(p.files[0]);
  });

  it('preloadArt resolves \'\' when the fetch rejects, with no unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const note = (reason: unknown) => void unhandled.push(reason);
    process.on('unhandledRejection', note);
    net = 'down';
    const { preloadArt } = await import('./Art');
    await expect(preloadArt('down.svg')).resolves.toBe('');
    // A covered page calls it and drops the promise.
    await open();
    vi.useRealTimers();
    await new Promise((r) => setTimeout(r, 20));
    process.off('unhandledRejection', note);
    expect(unhandled).toEqual([]);
  });

  it('has no cover and has the drawing in the first committed page after the pause closes', async () => {
    const p = await open();
    await p.said();
    await p.right();
    await p.run(1199);
    expect(p.phase()).toBe('done');
    p.commits.length = 0;
    // The pause closes now. No timer runs past this.
    await p.run(1);
    expect(p.phase()).toBeNull();
    expect(p.commits[0]).toEqual([false, true]);
  });

  it('preloadArt fills the map without the page, and keeps nothing that is not an SVG', async () => {
    const { preloadArt } = await import('./Art');
    await preloadArt('pre.svg');
    await preloadArt('pre.svg');
    expect(fetched).toEqual(['/art/pre.svg']);
    expect(document.querySelector('[data-art]')).toBeNull();
    vi.stubGlobal('fetch', async () => ({ ok: true, text: async () => '<!doctype html>' }));
    await expect(preloadArt('shell.svg')).resolves.toBe('');
    vi.stubGlobal('fetch', async () => ({ ok: true, text: async () => '<svg data-art="shell"></svg>' }));
    await expect(preloadArt('shell.svg')).resolves.toContain('<svg');
  });

  it('turns the pop off for reduced motion', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync('reading/src/styles.css', 'utf8');
    const pop = css.indexOf('.art.reveal {');
    expect(pop).toBeGreaterThan(-1);
    expect(css.slice(pop)).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.art\.reveal \{ animation: none; \}/);
  });
});
