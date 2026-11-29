import { describe, expect, it, vi } from 'vitest';
import { SOUNDS, TAKES, requests, run } from './gen-sounds';

// Letter-sound generation (plan D12). Only the dry run is exercised: nothing here calls the cloud.
describe('gen-sounds', () => {
  it('covers the 26 letters, sh, ch, th, ck and the short vowels, 3 takes each', () => {
    for (const s of [...'abcdefghijklmnopqrstuvwxyz', 'sh', 'ch', 'th', 'ck']) expect(SOUNDS[s], s).toBeTruthy();
    expect(TAKES).toBe(3);
    expect(requests()).toHaveLength(Object.keys(SOUNDS).length * 3);
  });

  it('sends only IPA, in a phoneme tag, with an en-US Chirp 3 HD voice', () => {
    for (const r of requests()) {
      expect(r.body.input.ssml).toMatch(/^<speak><phoneme alphabet="ipa" ph="[^"]+">[^<]+<\/phoneme><\/speak>$/);
      const [, ph, inner] = r.body.input.ssml.match(/ph="([^"]+)">([^<]+)</)!;
      expect(inner).toBe(ph);
      expect(r.body.voice.name).toContain('Chirp3-HD');
    }
  });

  it('prints the requests and calls nothing without --live', async () => {
    const call = vi.fn();
    const lines: string[] = [];
    await run([], { fetch: call as never, log: (s) => lines.push(s) });
    expect(call).not.toHaveBeenCalled();
    expect(lines.filter((l) => l.includes('phoneme'))).toHaveLength(requests().length);
  });
});
