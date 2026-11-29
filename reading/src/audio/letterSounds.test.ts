import { describe, expect, it, vi } from 'vitest';
import { loadSounds, segments, spell } from './letterSounds';

// Letter sounds with and without clips (plan D12). Made-up manifest.
const res = (ok: boolean, body?: unknown) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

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

  it('lights each letter in turn, plays only the clips there are, then says the word', async () => {
    const lit: number[] = [];
    const play = vi.fn(async (file: string) => (file === 'o.mp3' ? Promise.reject(new Error('missing file')) : undefined));
    const said: string[] = [];
    await spell('hop', { h: 'h.mp3', o: 'o.mp3' }, { light: (i) => lit.push(i), play, say: async (w) => void said.push(w), wait: async () => undefined });
    expect(lit).toEqual([0, 1, 2, -1]);
    expect(play.mock.calls.map((c) => c[0])).toEqual(['h.mp3', 'o.mp3']);
    expect(said).toEqual(['hop']);
  });
});
