// The POW, bark and chest sounds, made with WebAudio: no files.
let ctx: AudioContext | null = null;
let muted = false;
export const setBurstsMuted = (on: boolean) => (muted = on);

const NOTES = { pow: [660, 220], bark: [300, 180, 320, 170], chest: [520, 660, 780, 1040] } as const;

export function burst(kind: keyof typeof NOTES): void {
  if (muted || typeof AudioContext === 'undefined') return;
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
    NOTES[kind].forEach((hz, i) => {
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      const at = ctx!.currentTime + i * 0.09;
      osc.type = kind === 'bark' ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(hz, at);
      gain.gain.setValueAtTime(0.12, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.09);
      osc.connect(gain).connect(ctx!.destination);
      osc.start(at);
      osc.stop(at + 0.1);
    });
  } catch {
    // No sound.
  }
}
