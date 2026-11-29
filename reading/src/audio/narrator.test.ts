import { describe, expect, it } from 'vitest';
import { pickVoice, wordStarts, wordTimings } from './narrator';

const voice = (voiceURI: string, lang: string, localService = true) => ({ voiceURI, name: voiceURI, lang, localService }) as SpeechSynthesisVoice;

describe('narration', () => {
  it('finds the word a boundary falls in', () => {
    expect(wordStarts(['Rex', 'can', 'hop.'])).toEqual([0, 4, 8]);
  });
  it('estimates timings from the length of each word', () => {
    const t = wordTimings(['a', 'hopping'], 75);
    expect(t[0]).toBe(0);
    expect(t[1]).toBeGreaterThanOrEqual(200);
  });
  it('takes the saved voice, else a local en-US voice, else none', () => {
    const list = [voice('fr', 'fr-FR'), voice('cloud', 'en-US', false), voice('local', 'en-US'), voice('saved', 'en-GB')];
    expect(pickVoice(list, 'saved')?.voiceURI).toBe('saved');
    expect(pickVoice(list, null)?.voiceURI).toBe('local');
    expect(pickVoice([voice('fr', 'fr-FR')], null)).toBeUndefined();
  });
});
