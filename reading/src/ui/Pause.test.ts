// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The narrator's help against the child's tap, with a voice that takes time and records cancel and speak in order.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const log: string[] = [];
let manifest: { after: number; body: Record<string, string> | null };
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
  manifest = { after: 0, body: null };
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
  vi.stubGlobal('fetch', () => new Promise((r) => setTimeout(() => r({ ok: manifest.body !== null, json: async () => manifest.body }), manifest.after)));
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

async function open(step: 0 | 1) {
  const { act, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { Pause } = await import('./Pause');
  const { BOOKS, wordText } = await import('../content/books');
  const token = BOOKS.flatMap((b) => b.pages.flatMap((p) => p.tokens)).find((t) => t.wordId === 'w-run' && t.distractors)!;
  expect(wordText(token).toLowerCase()).toBe('run');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const answered = vi.fn();
  const draw = (gems: number, waiting: number, onAnswer: unknown = answered) =>
    root.render(createElement(Pause, { before: ['Rex', 'can'], token, step, gems, waiting, onAnswer, onDone: answered } as never));
  await act(async () => draw(0, 0));
  const run = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const tap = () => act(async () => host.querySelector<HTMLButtonElement>('[data-word="run"]')!.click());
  let open = true;
  const unmount = async () => {
    if (!open) return;
    open = false;
    await act(async () => root.unmount());
    host.remove();
  };
  close = unmount;
  const tapWrong = () => act(async () => host.querySelector<HTMLButtonElement>('[data-testid="choice"]:not([data-word="run"])')!.click());
  return { host, run, tap, tapWrong, unmount, answered, draw, redraw: (...a: Parameters<typeof draw>) => act(async () => draw(...a)) };
}

const READ = 'speak:You read run!';
const after = () => log.slice(log.indexOf(READ) + 1);

describe('the help never talks over the child (F1)', () => {
  it('step 0, a tap while the letters light: nothing is cancelled or said after "You read run!"', async () => {
    const p = await open(0);
    await p.run(800);
    await p.tap();
    await p.run(3000);
    expect(log).toContain(READ);
    expect(after()).toEqual([]);
    expect(p.host.querySelectorAll('.word-slot .lit')).toHaveLength(0);
  });

  it('a tap just after help opens', async () => {
    const p = await open(1);
    await p.run(2000);
    expect(p.host.querySelector('[data-phase="help"]')).not.toBeNull();
    await p.run(100);
    await p.tap();
    await p.run(3000);
    expect(after()).toEqual([]);
  });

  it('a clip that is playing is stopped', async () => {
    manifest.body = { r: 'r.mp3' };
    const p = await open(0);
    await p.run(100);
    await p.tap();
    await p.run(3000);
    expect(log).toContain('play:/sounds/r.mp3');
    expect(log).toContain('stop:/sounds/r.mp3');
    expect(log.filter((l) => l.startsWith('play:'))).toHaveLength(1);
  });

  it('a pause that closed says nothing later', async () => {
    const p = await open(0);
    await p.run(100);
    await p.unmount();
    log.length = 0;
    await vi.advanceTimersByTimeAsync(5000);
    expect(log).toEqual([]);
  });

  it('a slow manifest is given up after 1 s: the word is spelled while the pause is open', async () => {
    manifest = { after: 60_000, body: null };
    const p = await open(0);
    await p.run(1000 + 3 * 400 + 50);
    expect(log).toContain('speak:This says run.');
  });
});

describe('after the right picture (S1)', () => {
  it('a second tap changes nothing', async () => {
    const p = await open(1);
    await p.run(500);
    await p.tap();
    await p.run(400);
    await p.tap();
    // Nor does a wrong one: no wiggle on a finished pause.
    await p.tapWrong();
    await p.run(50);
    expect(p.host.querySelector('.wiggle')).toBeNull();
    await p.run(2000);
    expect(p.answered.mock.calls[0]![1]).toBe(500);
  });
});

describe('"Try again!" at step 0 (G1)', () => {
  it('stops the running help and says the word in the same utterance', async () => {
    const p = await open(0);
    await p.run(100);
    await p.tapWrong();
    await p.run(3000);
    expect(log.filter((l) => l.startsWith('speak:'))).toEqual(['speak:Try again! This says run.']);
    expect(p.host.querySelectorAll('.word-slot .lit')).toHaveLength(0);
  });

  it('at step 1 says "Try again!" only', async () => {
    const p = await open(1);
    await p.run(100);
    await p.tapWrong();
    await p.run(500);
    expect(log.filter((l) => l.startsWith('speak:'))).toEqual(['speak:Try again!']);
  });
});

describe('the flying gems match the pay (G2)', () => {
  /** Answers as the app does: the base waits at once, then the pay moves what the cap allows to the total. */
  async function pay(paid: number, base = 2) {
    const p = await open(1);
    const onAnswer = async () => {
      p.draw(10, base, onAnswer);
      await new Promise((r) => setTimeout(r, 300));
      p.draw(10 + paid, 0, onAnswer);
    };
    await p.redraw(10, 0, onAnswer);
    await p.tap();
    // Nothing flies before the pay: the waiting number alone would fly 2 over the cap.
    await p.run(150);
    expect(p.host.querySelectorAll('.fly')).toHaveLength(0);
    await p.run(450);
    return p.host.querySelectorAll('.fly').length;
  }

  it.each([
    [2, 2],
    [1, 1],
    [0, 0],
  ])('a pay of %i flies %i', async (paid, flying) => {
    expect(await pay(paid)).toBe(flying);
  });

  it('a pay that stays waiting flies what the waiting number rose by', async () => {
    const p = await open(1);
    const onAnswer = () => {
      p.draw(10, 1, onAnswer);
      return new Promise<void>(() => undefined);
    };
    await p.redraw(10, 0, onAnswer);
    await p.tap();
    await p.run(1100);
    expect(p.host.querySelectorAll('.fly')).toHaveLength(1);
  });
});
