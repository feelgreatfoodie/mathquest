// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLACES_KEY, put, read } from '../session/places';
import type { Pause } from '../engine/pauses';

// The Rack button: a child leaves a book by holding it, and the book reopens where it was left. Reading is rendered whole,
// with a made-up play and repo, a narrator that ends at once (or waits in `voice.lines`), and fake timers.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const voice = vi.hoisted(() => ({ held: false, lines: [] as (() => void)[], said: [] as string[] }));
vi.mock('../audio/narrator', () => ({
  say: (words: string[]) => {
    voice.said.push(words.join(' '));
    return voice.held ? new Promise<void>((r) => voice.lines.push(r)) : Promise.resolve();
  },
  stop: () => undefined,
  setMuted: () => undefined,
  isMuted: () => false,
  voices: () => [],
  VOICE_KEY: 'reading:v1:voice',
}));
vi.mock('../audio/bursts', () => ({ burst: () => undefined, setBurstsMuted: () => undefined }));

const KID = 'kid-a';
const REX = '01-rex-can-hop';
const MAX = '02-max-can-kick';
const RACK = 'button[aria-label="Hold to go to the rack"]';
/** Book 1 stops at "run" on page 3 and at "hop" on page 4. */
const PLAN: Pause[] = [{ page: 2, token: 2, wordId: 'w-run' }, { page: 3, token: 2, wordId: 'w-hop' }];

let close: () => Promise<void> = async () => undefined;

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  });
  vi.useFakeTimers();
  voice.held = false;
  voice.lines.length = 0;
  voice.said.length = 0;
  vi.stubGlobal('fetch', async () => ({ ok: false, text: async () => '', json: async () => null }));
});
afterEach(async () => {
  await close();
  close = async () => undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function fakes() {
  /** Each pay waits here until the test pays it, unless `at.once`. */
  const pays: ((n: number) => void)[] = [];
  const at = { once: true, finished: [] as unknown[] };
  const play = {
    plan: vi.fn((book: { id: string }) => (book.id === REX ? PLAN : [])),
    pause: vi.fn((_book: string, _word: string, result: { outcome: string }) => {
      const gems = result.outcome === 'firstTry' ? 1 : 0;
      return at.once ? Promise.resolve(gems) : new Promise<number>((r) => pays.push(r));
    }),
    finish: vi.fn(async (bookId: string) => {
      at.finished.push(read(KID, bookId));
      return 2;
    }),
    flush: vi.fn(async () => 0),
    waiting: vi.fn(() => 0),
  };
  const repo = {
    loadState: vi.fn(async () => ({ reads: {}, today: { date: '', earned: 0 } })),
    award: vi.fn(),
    saveCard: vi.fn(),
    appendEvents: vi.fn(),
    updateCard: vi.fn(),
  };
  const writes = () => [play.pause, play.finish, play.flush, repo.award, repo.saveCard, repo.appendEvents, repo.updateCard].map((f) => f.mock.calls.length);
  return { play, repo, pays, at, writes };
}

async function open(f = fakes(), displayName = 'Zed') {
  const { act, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { Reading } = await import('./Reading');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () =>
    root.render(createElement(Reading, { repo: f.repo, play: f.play, kidId: KID, wallet: { gems: 0, hero: 'knight', displayName } } as never)),
  );
  close = async () => {
    close = async () => undefined;
    await act(async () => root.unmount());
    host.remove();
  };
  const q = <T extends Element = HTMLButtonElement>(selector: string) => host.querySelector<T>(selector);
  const run = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const click = (selector: string) => act(async () => q(selector)!.click());
  const clickText = (text: string) => act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === text)!.click());
  const fire = (type: string, selector = RACK) => act(async () => void q(selector)!.dispatchEvent(new MouseEvent(type, { bubbles: true })));
  const page = () => Number(q('[data-testid="page"]')?.getAttribute('data-page') ?? 0);
  const phase = () => q('[data-testid="pause"]')?.getAttribute('data-phase') ?? null;
  const shown = (id: string) => Boolean(q(`[data-testid="${id}"]`));
  const word = () => q('[data-testid="word-slot"]')!.textContent!.toLowerCase();
  const rightTile = () => q(`[data-testid="choice"][data-word="${word()}"]`)!;
  const wrongTile = () => q(`[data-testid="choice"]:not([data-word="${word()}"])`)!;
  const startBook = async (book = REX) => {
    await click(`[data-testid="book-${book}"]`);
    await clickText('Read!');
    await run(0);
  };
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 400 && !done(); i++) await run(100);
    expect(done()).toBe(true);
  };
  return {
    ...f,
    host,
    act,
    q,
    run,
    click,
    clickText,
    fire,
    page,
    phase,
    shown,
    startBook,
    until,
    toPause: () => until(() => shown('pause')),
    right: () => act(async () => rightTile().click()),
    wrong: () => act(async () => wrongTile().click()),
    rightTile,
    wrongTile,
    /** Holds the button for the full 1.2 s. */
    leave: async () => {
      await fire('pointerdown');
      await run(1200);
      expect(shown('rack')).toBe(true);
    },
    /** Answers every pause until the end screen. */
    readOut: async () => {
      for (let i = 0; i < 600 && !shown('end'); i++) {
        if (phase() === 'ask' || phase() === 'again') await act(async () => rightTile().click());
        await run(200);
      }
      expect(shown('end')).toBe(true);
    },
  };
}
const place = (book = REX, kid = KID) => read(kid, book);
const opened = { page: 2, plan: PLAN, answered: [], words: [], gems: 0, pause: null };

describe('the button', () => {
  it('is on a page and a pause, as one element, and not on the rack, the cover or the end', async () => {
    const r = await open();
    expect(r.q(RACK)).toBeNull();
    await r.click(`[data-testid="book-${REX}"]`);
    expect(r.q(RACK)).toBeNull();
    await r.clickText('Read!');
    const button = r.q(RACK);
    expect(button).not.toBeNull();
    await r.until(() => r.page() === 2);
    expect(r.q(RACK)).toBe(button);
    await r.toPause();
    expect(r.q(RACK)).toBe(button);
    await r.readOut();
    expect(r.q(RACK)).toBeNull();
  });

  it('does not leave at a release at 1,199 ms, and leaves at 1,200 ms', async () => {
    const r = await open();
    await r.startBook();
    await r.fire('pointerdown');
    await r.run(1199);
    await r.fire('pointerup');
    await r.run(5000);
    expect([r.shown('rack'), place()]).toEqual([false, null]);
    await r.fire('pointerdown');
    await r.run(1199);
    expect(r.shown('rack')).toBe(false);
    await r.run(1);
    expect(r.shown('rack')).toBe(true);
  });

  it('says nothing on a short touch', async () => {
    const speak = vi.fn();
    vi.stubGlobal('speechSynthesis', { speak, cancel: speak, getVoices: () => [] });
    vi.stubGlobal('SpeechSynthesisUtterance', class {});
    const r = await open();
    await r.startBook();
    speak.mockClear();
    await r.fire('pointerdown');
    await r.fire('pointerup');
    expect(speak).not.toHaveBeenCalled();
    expect(r.q<HTMLElement>('.hold-hint')!.getAttribute('aria-label')).toBe('Hold to go to the rack');
  });

  it('is silenced with the rest by Reading’s mute', async () => {
    const { isMuted } = await import('@mq/ui/early/sounds');
    const r = await open();
    expect(isMuted()).toBe(false);
    await r.click('.mute');
    expect(isMuted()).toBe(true);
    await r.click('.mute');
    expect(isMuted()).toBe(false);
  });
});

describe('leaving and coming back', () => {
  /** Leaves, then checks the place and that the leave itself wrote nothing but the place. */
  async function left(r: Awaited<ReturnType<typeof open>>, expected: unknown) {
    const before = r.writes();
    await r.leave();
    expect(r.writes()).toEqual(before);
    expect(place()).toEqual(expected);
  }
  /** Reopens book 1: the saved page, and no new plan. */
  async function reopen(r: Awaited<ReturnType<typeof open>>, number: number) {
    r.play.plan.mockClear();
    await r.startBook();
    expect(r.play.plan).not.toHaveBeenCalled();
    expect(r.q('[data-testid="page"], [data-testid="pause"]')).not.toBeNull();
    if (r.shown('page')) expect(r.page()).toBe(number);
  }

  it('from a page: the same page again, from its start', async () => {
    const r = await open();
    await r.startBook();
    await r.until(() => r.page() === 2);
    await left(r, { ...opened, page: 1 });
    voice.held = true;
    await reopen(r, 2);
    expect(voice.said.at(-1)).toBe('Rex is big.');
  });

  it('from a pause nobody touched: a new pause', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await left(r, opened);
    await reopen(r, 3);
    await r.toPause();
    expect(r.phase()).toBe('ask');
    await r.right();
    expect(r.play.pause.mock.calls[0]![2]).toEqual({ outcome: 'firstTry', unpromptedError: false });
  });

  it('after a hint: the hint still counts', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.run(31_000);
    await r.click('[aria-label="Hint"]');
    await left(r, { ...opened, pause: { wrong: 0, hints: 1, unpromptedError: false } });
    await reopen(r, 3);
    await r.toPause();
    expect([r.phase(), r.q('[aria-label="Hint"]')]).toEqual(['ask', null]);
    await r.run(31_000);
    expect(r.q('[aria-label="Hint"]')).not.toBeNull();
    await r.right();
    expect(r.play.pause.mock.calls[0]![2]).toEqual({ outcome: 'afterHelp', unpromptedError: false });
  });

  it.each(['dim', 'again'])('from "%s": it reopens as "Try again!", and is no first try', async (from) => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.wrong();
    if (from === 'again') await r.run(2100);
    expect(r.phase()).toBe(from);
    await left(r, { ...opened, pause: { wrong: 1, hints: 0, unpromptedError: true } });
    voice.said.length = 0;
    await reopen(r, 3);
    await r.toPause();
    expect([r.phase(), voice.said.at(-1)]).toEqual(['again', 'Try again!']);
    await r.right();
    expect(r.play.pause.mock.calls[0]![2]).toEqual({ outcome: 'afterTryAgain', unpromptedError: true });
  });

  it('from "done": the word is answered, kept and paid once', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.right();
    expect(r.phase()).toBe('done');
    await left(r, { ...opened, answered: [2], words: ['run'], gems: 1 });
    await reopen(r, 3);
    expect(r.shown('art-cover')).toBe(false);
    // Page 3 turns, and the narrator stops on page 4 for "hop".
    await r.toPause();
    expect(r.q('[data-testid="word-slot"]')!.textContent).toBe('hop');
    expect(r.play.pause).toHaveBeenCalledTimes(1);
  });

  // The plan's gap: the saved pause has not opened yet, so the button must keep it.
  it('again before the reopened pause shows: the wrong tap is still kept', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.wrong();
    await r.leave();
    voice.held = true;
    await reopen(r, 3);
    expect(r.page()).toBe(3);
    await r.leave();
    expect(place()!.pause).toEqual({ wrong: 1, hints: 0, unpromptedError: true });
  });

  it('gives only the first pause after the reopening the saved state', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.wrong();
    await r.leave();
    await r.startBook();
    await r.toPause();
    await r.right();
    await r.until(() => r.page() === 4 || r.phase() === 'ask');
    await r.toPause();
    expect(r.phase()).toBe('ask');
  });

  it('never carries the saved pause to another page', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.wrong();
    await r.leave();
    await r.startBook();
    await r.toPause();
    expect(r.phase()).toBe('again');
    await r.right();
    await r.run(1300);
    // Page 4, the next planned one, left before any tap.
    await r.toPause();
    expect(r.q('[data-testid="word-slot"]')!.textContent).toBe('hop');
    await r.leave();
    expect([place()!.page, place()!.pause]).toEqual([3, null]);
  });

  it('with a right tap in the same tick pays exactly once and counts the page', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.fire('pointerdown');
    await r.run(1199);
    await r.act(async () => {
      r.rightTile().click();
      vi.advanceTimersByTime(1);
    });
    await r.run(5000);
    expect([r.shown('rack'), r.play.pause.mock.calls.length]).toEqual([true, 1]);
    expect(place()).toEqual({ ...opened, answered: [2], words: ['run'], gems: 1 });
  });

  it('with a wrong tap in the same tick keeps the wrong tap', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.fire('pointerdown');
    await r.run(1199);
    await r.act(async () => {
      r.wrongTile().click();
      vi.advanceTimersByTime(1);
    });
    expect(place()!.pause).toEqual({ wrong: 1, hints: 0, unpromptedError: true });
  });

  it('with a hold that started before a page turn and a pause leaves with the new place', async () => {
    const r = await open();
    await r.startBook();
    await r.until(() => r.page() === 2);
    await r.run(4000);
    expect(r.page()).toBe(2);
    await r.fire('pointerdown');
    await r.run(600);
    expect(r.shown('pause')).toBe(true);
    await r.act(async () => r.wrongTile().click());
    await r.run(600);
    expect(r.shown('rack')).toBe(true);
    expect(place()).toEqual({ ...opened, pause: { wrong: 1, hints: 0, unpromptedError: true } });
  });

  it('with a hold across a page turn alone leaves with the new page', async () => {
    const r = await open();
    await r.startBook();
    // Page 1 has been read; it turns at 4.5 s.
    await r.run(4000);
    await r.fire('pointerdown');
    await r.run(600);
    expect(r.page()).toBe(2);
    await r.run(600);
    expect(place()).toEqual({ ...opened, page: 1 });
  });

  it('leaves no timer of the closed book that can turn a page, say a word or finish', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.right();
    await r.run(1300);
    await r.toPause();
    await r.right();
    await r.run(1300);
    // The last page, read, waiting to turn into the end.
    await r.until(() => r.page() === 6);
    await r.leave();
    const said = voice.said.length;
    await r.run(60_000);
    expect([r.shown('rack'), r.play.finish.mock.calls.length, voice.said.length]).toEqual([true, 0, said]);
  });

  it('leaves no timer of an open "done" pause', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.fire('pointerdown');
    await r.run(1000);
    await r.right();
    await r.run(200);
    const said = voice.said.length;
    await r.run(60_000);
    expect([r.shown('rack'), voice.said.length]).toEqual([true, said]);
  });

  it('holds no name, whatever the name is', async () => {
    const stored: string[] = [];
    for (const name of ['Zed', 'Hop']) {
      localStorage.clear();
      const r = await open(fakes(), name);
      await r.startBook();
      await r.toPause();
      await r.right();
      await r.leave();
      stored.push(localStorage.getItem(PLACES_KEY)!);
      await close();
    }
    expect(stored[1]).toBe(stored[0]);
    expect(stored[0]).not.toContain('Zed');
  });

  it('with a full or blocked localStorage still leaves; only the place is lost', async () => {
    const r = await open();
    await r.startBook();
    localStorage.setItem = () => {
      throw new Error('full');
    };
    await r.leave();
    await r.startBook();
    expect(r.page()).toBe(1);
  });

  it('starts at page 1 with a new plan when the place does not fit the book', async () => {
    put(KID, REX, { ...opened, plan: [{ page: 2, token: 0, wordId: 'w-run' }] });
    const r = await open();
    await r.startBook();
    expect([r.page(), r.play.plan.mock.calls.length, place()]).toEqual([1, 1, null]);
  });
});

describe('a place is used once (I1)', () => {
  it('is gone from the disk before the first page shows, so an app closed then starts the book new', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.leave();
    await r.startBook();
    expect(place()).toBeNull();
    await r.toPause();
    await r.right();
    await r.run(100);
    // The app is closed without the button.
    await close();
    const next = await open();
    await next.startBook();
    expect([next.page(), next.play.plan.mock.calls.length, next.play.pause.mock.calls.length]).toEqual([1, 1, 0]);
  });

  // E3: access off, the update notice and sign out each take Reading off the screen.
  it('is left as it was when the screen is replaced and the place was not taken', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.leave();
    const stored = localStorage.getItem(PLACES_KEY);
    await r.click(`[data-testid="book-${REX}"]`);
    await close();
    expect(localStorage.getItem(PLACES_KEY)).toBe(stored);
  });

  it('is not written again when the screen replaces a resumed reading', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.leave();
    await r.startBook();
    await close();
    expect(place()).toBeNull();
  });

  it('is not written when the screen replaces a reading that never left', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await close();
    expect(localStorage.getItem(PLACES_KEY)).toBeNull();
  });
});

// The app is closed after a leave: only the device's storage reaches the next open.
describe('a leave, then the app opened again', () => {
  it('asks no answered page, with a new mount and a new Play', async () => {
    const first = await open();
    await first.startBook();
    await first.toPause();
    await first.right();
    expect(first.phase()).toBe('done');
    await first.leave();
    await close();

    const next = await open(fakes());
    await next.startBook();
    expect([next.play.plan.mock.calls.length, next.page(), next.shown('pause')]).toEqual([0, 3, false]);
    await next.readOut();
    // "run" on page 3 was answered before the app was closed. Only "hop" is asked.
    expect(next.play.pause.mock.calls.map((c) => c[1])).toEqual(['w-hop']);
    expect(first.play.pause.mock.calls.map((c) => c[1])).toEqual(['w-run']);
  });
});

describe('finishing', () => {
  it('after a resume pays exactly 1 chest, and the end counts the gems from before the leave', async () => {
    const r = await open();
    await r.startBook();
    await r.toPause();
    await r.right();
    await r.leave();
    await r.startBook();
    // A stale place, as one left by anything else: the finish removes it before it pays the chest.
    put(KID, REX, opened);
    await r.readOut();
    // The count-up, one gem a render.
    for (let i = 0; i < 10; i++) await r.run(200);
    expect(r.play.finish.mock.calls).toEqual([[REX]]);
    expect([r.at.finished, place()]).toEqual([[null], null]);
    // 1 before the leave, 1 for "hop", a chest of 2.
    expect(r.q('[data-testid="end-gems"]')!.textContent).toContain('+4');
    expect([...r.host.querySelectorAll('.chip')].map((c) => c.textContent)).toEqual(['run', 'hop']);
    r.play.plan.mockClear();
    await r.clickText('Read again');
    expect([r.page(), r.play.plan.mock.calls.length]).toEqual([1, 1]);
  });
});

describe('a pay still on its way at the leave', () => {
  async function leftUnpaid() {
    const f = fakes();
    f.at.once = false;
    const r = await open(f);
    await r.startBook();
    await r.toPause();
    await r.right();
    await r.leave();
    expect(place()!.gems).toBe(0);
    const pay = async () => {
      await r.act(async () => r.pays[0]!(1));
      await r.run(0);
    };
    return { r, pay };
  }

  it('goes to the book’s stored place, and to the total', async () => {
    const { r, pay } = await leftUnpaid();
    await pay();
    expect(place()!.gems).toBe(1);
    expect(r.q('[data-testid="gems"]')!.textContent).toBe('1');
  });

  it('goes to that book’s place and not to another book that is open', async () => {
    const { r, pay } = await leftUnpaid();
    await r.startBook(MAX);
    await pay();
    expect(place()!.gems).toBe(1);
    await r.leave();
    expect(place(MAX)!.gems).toBe(0);
  });

  it('goes to nothing when the same book has taken its place again', async () => {
    const { r, pay } = await leftUnpaid();
    await r.startBook();
    expect(place()).toBeNull();
    await pay();
    expect(place()).toBeNull();
    await r.leave();
    expect(place()!.gems).toBe(0);
  });
});
