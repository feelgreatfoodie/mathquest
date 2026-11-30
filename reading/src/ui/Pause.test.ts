// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tapBase } from '../engine/gems';
import type { PauseResult } from '../engine/ladder';

// The pause with a voice that records every call, and fake timers. Between the opening and the right tap the voice never says
// the word.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const log: string[] = [];
let manifest: Record<string, string> | null;
let close: () => Promise<void> = async () => undefined;

class Utterance {
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onboundary = null;
  constructor(public text: string) {}
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  log.length = 0;
  manifest = null;
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
  vi.stubGlobal('speechSynthesis', {
    speak(u: Utterance) {
      log.push(`speak:${u.text}`);
      setTimeout(() => u.onend?.(), 1000);
    },
    cancel: () => log.push('cancel'),
    getVoices: () => [],
    addEventListener() {},
    removeEventListener() {},
  });
  vi.stubGlobal('fetch', async () => ({ ok: manifest !== null, json: async () => manifest }));
  vi.stubGlobal(
    'Audio',
    class {
      constructor(private src: string) {}
      play() {
        log.push(`play:${this.src}`);
        return Promise.resolve();
      }
      pause() {
        log.push(`stop:${this.src}`);
      }
    },
  );
});
afterEach(async () => {
  await close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open(wordId = 'w-run') {
  const { act, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { Pause } = await import('./Pause');
  const { BOOKS } = await import('../content/books');
  const token = BOOKS.flatMap((b) => b.pages.flatMap((p) => p.tokens)).find((t) => t.wordId === wordId && t.distractors)!;
  const word = wordId.slice(2);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const answered = vi.fn();
  const done = vi.fn();
  const draw = (gems: number, waiting: number, onAnswer: unknown = answered) =>
    root.render(createElement(Pause, { before: ['Rex', 'can'], token, gems, waiting, onAnswer, onDone: done } as never));
  await act(async () => draw(0, 0));
  const run = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const click = (selector: string) => act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
  let isOpen = true;
  const unmount = async () => {
    if (!isOpen) return;
    isOpen = false;
    await act(async () => root.unmount());
    host.remove();
  };
  close = unmount;
  return {
    host,
    run,
    unmount,
    answered,
    done,
    draw,
    redraw: (...a: Parameters<typeof draw>) => act(async () => draw(...a)),
    right: () => click(`[data-word="${word}"]`),
    wrong: () => click(`[data-testid="choice"]:not([data-word="${word}"])`),
    press: () => click('[aria-label="Hint"]'),
    hintButton: () => host.querySelector('[aria-label="Hint"]'),
    phase: () => host.querySelector('[data-testid="pause"]')!.getAttribute('data-phase'),
    line: () => host.querySelector('[role="status"]')!.textContent,
    lit: () => [...host.querySelectorAll('.word-slot .lit')].map((e) => e.textContent).join(''),
    result: () => answered.mock.calls[0]?.[0] as PauseResult | undefined,
  };
}

const act = async (fn: () => void) => (await import('react')).act(async () => fn());
const spoken = () => log.filter((l) => l.startsWith('speak:'));
const played = () => log.filter((l) => l.startsWith('play:'));
const naming = (word: string) => spoken().filter((l) => new RegExp(`\\b${word}\\b`, 'i').test(l));

describe('the voice never says the word before the right tap', () => {
  it.each([0, 1, 2])('for 120 s with %i wrong taps', async (wrongs) => {
    const p = await open();
    for (let i = 0; i < wrongs; i++) {
      await p.run(5000);
      await p.wrong();
      await p.run(2500);
    }
    await p.run(120_000);
    expect(naming('run')).toEqual([]);
    expect(spoken()).toEqual(Array(wrongs).fill('speak:Try again!'));
    expect([p.phase(), p.done.mock.calls.length, p.answered.mock.calls.length]).toEqual([wrongs ? 'again' : 'ask', 0, 0]);
    expect(p.host.textContent).not.toContain('This says');
    expect(p.host.querySelector('.glow')).toBeNull();
  });

  it.each([1, 2, 3])('with %i hints', async (hints) => {
    manifest = { r: 'r.mp3', u: 'u.mp3', n: 'n.mp3' };
    const p = await open();
    await p.run(31_000);
    for (let i = 0; i < hints; i++) {
      await p.press();
      await p.run(10_000);
    }
    expect(spoken()).toEqual([]);
    await p.right();
    expect(spoken()).toEqual(['speak:You read run!']);
    expect(p.result()).toEqual({ outcome: 'afterHelp', unpromptedError: false });
  });
});

describe('a wrong tap', () => {
  it('dims the tiles for 2 s, ignores taps at 1.9 s and takes them at 2.1 s', async () => {
    const p = await open();
    await p.wrong();
    expect(p.host.querySelector('.wiggle')).toBeNull();
    await p.run(20);
    expect(p.host.querySelectorAll('.choice.dim[aria-disabled="true"]')).toHaveLength(3);
    expect(p.host.querySelector('.choice[disabled]')).toBeNull();
    expect([p.phase(), p.line()]).toEqual(['dim', 'Tap the picture.']);
    expect(spoken()).toEqual([]);
    await p.run(1880);
    await p.right();
    expect([p.phase(), p.answered.mock.calls.length]).toEqual(['dim', 0]);
    await p.run(200);
    expect([p.phase(), p.line()]).toEqual(['again', 'Try again!']);
    expect(spoken()).toEqual(['speak:Try again!']);
    expect(p.host.querySelectorAll('.choice.dim, .choice[aria-disabled="true"]')).toHaveLength(0);
    await p.right();
    expect(p.result()).toEqual({ outcome: 'afterTryAgain', unpromptedError: true });
  });

  it('gives no new wiggle for a tap in the dim, and a right tap in it changes nothing', async () => {
    const p = await open();
    const wiggling = () => [...p.host.querySelectorAll('.wiggle')].map((e) => e.getAttribute('data-word'));
    const others = () => [...p.host.querySelectorAll<HTMLButtonElement>('[data-testid="choice"]:not([data-word="run"])')];
    const [first, second] = others();
    await act(() => first!.click());
    await p.run(20);
    await act(() => second!.click());
    await p.run(20);
    expect(wiggling()).toEqual([first!.getAttribute('data-word')]);
    await p.run(500);
    await p.right();
    await p.run(20);
    expect([p.phase(), p.answered.mock.calls.length, wiggling()]).toEqual(['dim', 0, [first!.getAttribute('data-word')]]);
    await p.run(2000);
    await p.right();
    expect(p.answered.mock.calls[0]![1]).toBe(2560);
  });

  it('a second one dims and says "Try again!" again', async () => {
    const p = await open();
    await p.wrong();
    await p.run(2100);
    await p.wrong();
    expect(p.phase()).toBe('dim');
    await p.run(2100);
    expect(spoken()).toEqual(['speak:Try again!', 'speak:Try again!']);
  });
});

describe('the "?" button', () => {
  it('ignores a press during the dim, which counts as no press', async () => {
    manifest = { r: 'r.mp3', u: 'u.mp3', n: 'n.mp3' };
    const p = await open();
    await p.run(31_000);
    await p.wrong();
    expect(p.hintButton()!.getAttribute('aria-disabled')).toBe('true');
    expect(p.hintButton()!.className).toContain('dim');
    expect(p.hintButton()!.hasAttribute('disabled')).toBe(false);
    await p.press();
    await p.run(1000);
    expect([p.lit(), played()]).toEqual(['', []]);
    await p.run(1100);
    expect(spoken()).toEqual(['speak:Try again!']);
    expect(p.hintButton()!.hasAttribute('aria-disabled')).toBe(false);
    // The next press is the first one: the first letter only.
    await p.press();
    await p.run(5000);
    expect(played()).toEqual(['play:/sounds/r.mp3']);
    await p.right();
    expect(p.result()).toEqual({ outcome: 'afterHelp', unpromptedError: true });
  });

  it('a press in the dim alone leaves the pause unhinted', async () => {
    const p = await open();
    await p.run(31_000);
    await p.wrong();
    await p.press();
    await p.run(2100);
    await p.right();
    expect(p.result()!.outcome).toBe('afterTryAgain');
  });

  it('shows at 30 s even when that is during a dim', async () => {
    const p = await open();
    await p.run(29_000);
    await p.wrong();
    await p.run(1500);
    expect([p.phase(), p.hintButton() !== null]).toEqual(['dim', true]);
  });

  it.each([false, true])('is absent at 29 s and there at 31 s (a wrong tap at 20 s: %s)', async (tapped) => {
    const p = await open();
    expect(p.host.querySelector('.hint-slot')).not.toBeNull();
    await p.run(20_000);
    if (tapped) await p.wrong();
    await p.run(9000);
    expect(p.hintButton()).toBeNull();
    await p.run(2000);
    expect(p.hintButton()!.textContent).toBe('?');
    await p.right();
    expect(p.hintButton()).toBeNull();
    expect(p.host.querySelector('.hint-slot')).not.toBeNull();
  });

  it('sounds the first letter once, and then each letter in turn, 1 s lit and 0.4 s dark', async () => {
    manifest = { r: 'r.mp3', u: 'u.mp3', n: 'n.mp3' };
    const p = await open();
    await p.run(31_000);
    await p.press();
    await p.run(50);
    expect([p.lit(), played()]).toEqual(['r', ['play:/sounds/r.mp3']]);
    await p.run(3000);
    expect([p.lit(), played()]).toEqual(['', ['play:/sounds/r.mp3']]);
    log.length = 0;
    await p.press();
    await p.run(50);
    expect(p.lit()).toBe('r');
    await p.run(900);
    expect(p.lit()).toBe('r');
    await p.run(100);
    expect(p.lit()).toBe('');
    await p.run(400);
    expect(p.lit()).toBe('u');
    await p.run(1400);
    expect(p.lit()).toBe('n');
    await p.run(1400);
    expect([p.lit(), played()]).toEqual(['', ['play:/sounds/r.mp3', 'play:/sounds/u.mp3', 'play:/sounds/n.mp3']]);
    expect(spoken()).toEqual([]);
  });

  it('lights in silence with no clips, and plays none when muted', async () => {
    const p = await open();
    await p.run(31_000);
    await p.press();
    await p.run(100);
    expect([p.lit(), played(), spoken()]).toEqual(['r', [], []]);
    await p.unmount();

    vi.resetModules();
    log.length = 0;
    manifest = { r: 'r.mp3' };
    const { setMuted } = await import('../audio/narrator');
    setMuted(true);
    const q = await open();
    await q.run(31_000);
    await q.press();
    await q.run(100);
    expect([q.lit(), played()]).toEqual(['r', []]);
  });

  it('a new press stops the running hint and starts its own', async () => {
    manifest = { r: 'r.mp3', u: 'u.mp3', n: 'n.mp3' };
    const p = await open();
    await p.run(31_000);
    await p.press();
    await p.run(100);
    await p.press();
    await p.run(5000);
    expect(log).toContain('stop:/sounds/r.mp3');
    expect(played()).toEqual(['play:/sounds/r.mp3', 'play:/sounds/r.mp3', 'play:/sounds/u.mp3', 'play:/sounds/n.mp3']);
  });

  it.each([
    ['"Try again!"', 'speak:Try again!'],
    ['"You read run!"', 'speak:You read run!'],
  ])('a running hint stops for %s, and a hint stops the voice', async (_name, line) => {
    manifest = { r: 'r.mp3', u: 'u.mp3', n: 'n.mp3' };
    const p = await open();
    await p.run(31_000);
    await p.press();
    await p.press();
    // The dim leaves the running hint going; "Try again!" at its end stops it.
    if (line === 'speak:Try again!') await p.wrong();
    await p.run(100);
    log.length = 0;
    if (line === 'speak:You read run!') await p.right();
    await p.run(3000);
    expect(log).toContain(line);
    expect(log.some((l) => l.startsWith('stop:'))).toBe(true);
    expect(log.slice(log.indexOf(line)).filter((l) => l.startsWith('play:'))).toEqual([]);
    expect(p.lit()).toBe('');
    if (line === 'speak:Try again!') {
      log.length = 0;
      await p.press();
      expect(log).toContain('cancel');
      expect(log.filter((l) => l.startsWith('speak:'))).toEqual([]);
    }
  });

  it('a closed pause sounds nothing later', async () => {
    manifest = { r: 'r.mp3', u: 'u.mp3', n: 'n.mp3' };
    const p = await open();
    await p.run(31_000);
    await p.press();
    await p.press();
    await p.run(100);
    await p.unmount();
    log.length = 0;
    await vi.advanceTimersByTimeAsync(5000);
    expect(log.filter((l) => !l.startsWith('stop:'))).toEqual([]);
  });

  it('a digraph is one sound', async () => {
    manifest = { k: 'k.mp3', i: 'i.mp3', ck: 'ck.mp3' };
    const p = await open('w-kick');
    await p.run(31_000);
    await p.press();
    await p.press();
    await p.run(6000);
    expect(played().slice(1)).toEqual(['play:/sounds/k.mp3', 'play:/sounds/i.mp3', 'play:/sounds/ck.mp3']);
  });
});

describe('after the right picture', () => {
  it('says "You read run!", and a second tap changes nothing', async () => {
    const p = await open();
    await p.run(500);
    await p.right();
    await p.run(400);
    await p.right();
    // Nor does a wrong one: no wiggle on a finished pause.
    await p.wrong();
    await p.run(50);
    expect(p.host.querySelector('.wiggle')).toBeNull();
    expect(p.line()).toBe('You read run!');
    await p.run(2000);
    expect([p.answered.mock.calls.length, p.answered.mock.calls[0]![1]]).toEqual([1, 500]);
  });
});

describe('the flying gems match the pay', () => {
  /** Answers as the app does: the base waits at once, then the pay moves what the cap allows to the total. */
  async function pay(how: 'first' | 'again' | 'hint', paid?: number) {
    const p = await open();
    const onAnswer = async (result: PauseResult) => {
      const base = tapBase(result.outcome);
      p.draw(10, base, onAnswer);
      await new Promise((r) => setTimeout(r, 300));
      p.draw(10 + (paid ?? base), 0, onAnswer);
    };
    await p.redraw(10, 0, onAnswer);
    if (how === 'again') {
      await p.wrong();
      await p.run(2100);
    }
    if (how === 'hint') {
      await p.run(31_000);
      await p.press();
    }
    await p.right();
    // Nothing flies before the pay: the waiting number alone would fly over the cap.
    await p.run(150);
    expect(p.host.querySelectorAll('.fly')).toHaveLength(0);
    await p.run(450);
    return p.host.querySelectorAll('.fly').length;
  }

  it('flies 1 gem for a first try', async () => expect(await pay('first')).toBe(1));
  it('flies none when the day’s cap pays 0', async () => expect(await pay('first', 0)).toBe(0));
  it('flies none after "Try again!"', async () => expect(await pay('again')).toBe(0));
  it('flies none after a hint', async () => expect(await pay('hint')).toBe(0));

  it('a pay that stays waiting flies what the waiting number rose by', async () => {
    const p = await open();
    const onAnswer = () => {
      p.draw(10, 1, onAnswer);
      return new Promise<void>(() => undefined);
    };
    await p.redraw(10, 0, onAnswer);
    await p.right();
    await p.run(1100);
    expect(p.host.querySelectorAll('.fly')).toHaveLength(1);
  });
});

// The pay starts in the right tap itself, so a double render or a second tap before the next render must not start another.
describe('one right tap, one pay', () => {
  async function strict(taps: number) {
    const { act, createElement, StrictMode } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { Pause } = await import('./Pause');
    const { BOOKS } = await import('../content/books');
    const token = BOOKS.flatMap((b) => b.pages.flatMap((p) => p.tokens)).find((t) => t.wordId === 'w-run' && t.distractors)!;
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const answered = vi.fn();
    close = async () => {
      await act(async () => root.unmount());
      host.remove();
    };
    await act(async () => root.render(createElement(StrictMode, null, createElement(Pause, { before: [], token, gems: 0, waiting: 0, onAnswer: answered, onDone: () => undefined }))));
    const tile = host.querySelector<HTMLButtonElement>('[data-word="run"]')!;
    await act(async () => {
      for (let i = 0; i < taps; i++) tile.click();
    });
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    return answered.mock.calls.length;
  }

  it('calls onAnswer exactly once under StrictMode', async () => {
    expect(await strict(1)).toBe(1);
  });

  it('calls it once for a double tap in one tick', async () => {
    expect(await strict(2)).toBe(1);
  });
});
