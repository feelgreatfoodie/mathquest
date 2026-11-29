import { canHear } from '@mq/ui/early/useSpeech';

// The narrator (PDR 4.10, plan D10): speechSynthesis with a highlight from boundary events, and estimated word timings where
// the voice sends none. Muted, the highlight still moves.

export const VOICE_KEY = 'reading:v1:voice';
const RATE = 0.85;
const MAX_PITCH = 1.15;
/** Estimated ms for one character at rate 1. */
const CHAR_MS = 75;

let muted = false;
export const setMuted = (on: boolean) => (muted = on);
export const isMuted = () => muted;

export const wordStarts = (words: readonly string[]): number[] => words.map((_, i) => words.slice(0, i).reduce((n, w) => n + w.length + 1, 0));
export const wordTimings = (words: readonly string[], charMs = CHAR_MS / RATE): number[] =>
  words.map((_, i) => words.slice(0, i).reduce((n, w) => n + Math.max(200, w.length * charMs), 0));

export function pickVoice(voices: readonly SpeechSynthesisVoice[], saved: string | null): SpeechSynthesisVoice | undefined {
  const us = voices.filter((v) => v.lang.replace('_', '-') === 'en-US');
  return voices.find((v) => v.voiceURI === saved) ?? us.find((v) => v.localService) ?? us[0];
}

export const voices = (): SpeechSynthesisVoice[] => window.speechSynthesis?.getVoices?.() ?? [];

export function stop(): void {
  try {
    window.speechSynthesis?.cancel();
  } catch {
    // Nothing to stop.
  }
}

/** Says the words as one sentence and calls `onWord` as each is reached. Resolves when done: it never hangs. */
export function say(words: readonly string[], onWord: (index: number) => void = () => undefined, opts: { max?: boolean } = {}): Promise<void> {
  const text = words.join(' ');
  const synth = window.speechSynthesis;
  const quiet = muted || !canHear() || !synth || typeof SpeechSynthesisUtterance === 'undefined';
  const times = wordTimings(words);
  const total = times.at(-1)! + Math.max(200, (words.at(-1)?.length ?? 0) * (CHAR_MS / RATE));
  return new Promise((resolve) => {
    let done = false;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const finish = () => {
      if (done) return;
      done = true;
      timers.forEach(clearTimeout);
      clearTimeout(limit);
      resolve();
    };
    // The estimate moves the highlight until the voice sends a boundary of its own.
    const estimate = () => (timers = times.map((t, i) => setTimeout(() => onWord(i), t)));
    const limit = setTimeout(finish, total + (quiet ? 0 : 2500));
    if (quiet) return void estimate();
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = RATE;
      u.pitch = opts.max ? MAX_PITCH : 1;
      const voice = pickVoice(voices(), localStorage.getItem(VOICE_KEY));
      if (voice) u.voice = voice;
      const starts = wordStarts(words);
      u.onboundary = (e) => {
        timers.forEach(clearTimeout);
        timers = [];
        onWord(Math.max(0, starts.filter((s) => s <= e.charIndex).length - 1));
      };
      u.onend = finish;
      u.onerror = finish;
      estimate();
      synth.speak(u);
    } catch {
      finish();
    }
  });
}
