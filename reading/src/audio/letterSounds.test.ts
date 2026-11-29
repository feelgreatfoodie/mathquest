import { describe, expect, it, vi } from 'vitest';
import { DARK_MS, LIT_MS, loadSounds, segments, spell } from './letterSounds';

// Letter sounds with and without clips (plan D12). Made-up manifest.
const res = (ok: boolean, body?: unknown) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

/** Every light, clip and wait, in order. */
function trace() {
  const steps: string[] = [];
  return {
    steps,
    out: {
      light: (i: number) => void steps.push(`light ${i}`),
      play: async (file: string) => {
        steps.push(`play ${file}`);
        if (file === 'o.mp3') throw new Error('missing file');
      },
      wait: async (ms: number) => void steps.push(`wait ${ms}`),
    },
  };
}

describe('letter sounds', () => {
  it('is empty with no manifest, a bad one, or no network', async () => {
    expect(await loadSounds(res(false))).toEqual({});
    expect(await loadSounds((async () => ({ ok: true, json: async () => Promise.reject(new Error('html')) })) as never)).toEqual({});
    expect(await loadSounds((async () => Promise.reject(new Error('offline'))) as never)).toEqual({});
  });

  it('gives up on the manifest after 1 s', async () => {
    vi.useFakeTimers();
    let got: unknown = 'waiting';
    void loadSounds((() => new Promise(() => undefined)) as never).then((s) => (got = s));
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
    expect(got).toEqual({});
  });

  it('reads the manifest', async () => {
    expect(await loadSounds(res(true, { h: 'h.mp3' }))).toEqual({ h: 'h.mp3' });
  });

  it('splits a word with sh, ch, th and ck as one sound', () => {
    expect([segments('kick'), segments('ship'), segments('hop')]).toEqual([['k', 'i', 'ck'], ['sh', 'i', 'p'], ['h', 'o', 'p']]);
  });

  it('sounds each letter in turn, 1 s lit and 0.4 s dark, never blended and never the word', async () => {
    const t = trace();
    await spell('hop', { h: 'h.mp3', o: 'o.mp3' }, t.out);
    expect([LIT_MS, DARK_MS]).toEqual([1000, 400]);
    expect(t.steps).toEqual(['light 0', 'wait 1000', 'play h.mp3', 'light -1', 'wait 400', 'light 1', 'wait 1000', 'play o.mp3', 'light -1', 'wait 400', 'light 2', 'wait 1000', 'light -1']);
  });

  it('sounds the first letter only when asked for 1', async () => {
    const t = trace();
    await spell('hop', { h: 'h.mp3' }, t.out, 1);
    expect(t.steps).toEqual(['light 0', 'wait 1000', 'play h.mp3', 'light -1']);
  });

  it('does nothing more once cancelled', async () => {
    const t = trace();
    await spell('hop', {}, t.out, 3, () => t.steps.length >= 2);
    expect(t.steps).toEqual(['light 0', 'wait 1000']);
  });
});
