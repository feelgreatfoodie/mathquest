// Letter-sound clips (plan D12). reading/public/sounds/manifest.json maps a letter or digraph to a file. No manifest and no
// file are normal: the letters then light in silence and the voice says the whole word. Never ask the child to sound out.

export type Sounds = Record<string, string>;
const DIGRAPHS = ['sh', 'ch', 'th', 'ck'];
/** About 0.4 s a letter. */
export const LETTER_MS = 400;

export async function loadSounds(get: typeof fetch = fetch): Promise<Sounds> {
  try {
    const res = await get('/sounds/manifest.json');
    return res.ok ? ((await res.json()) as Sounds) : {};
  } catch {
    return {};
  }
}

export function segments(word: string): string[] {
  const w = word.toLowerCase();
  const out: string[] = [];
  for (let i = 0; i < w.length; ) {
    const two = w.slice(i, i + 2);
    const take = DIGRAPHS.includes(two) ? two : w[i]!;
    out.push(take);
    i += take.length;
  }
  return out;
}

export interface SpellOut {
  /** The segment to light, or -1 for none. */
  light: (index: number) => void;
  play: (file: string) => Promise<void>;
  say: (word: string) => Promise<unknown>;
  wait: (ms: number) => Promise<void>;
}

export async function spell(word: string, sounds: Sounds, out: SpellOut): Promise<void> {
  for (const [i, part] of segments(word).entries()) {
    out.light(i);
    const file = sounds[part];
    await Promise.all([out.wait(LETTER_MS), file ? out.play(file).catch(() => undefined) : undefined]);
  }
  out.light(-1);
  await out.say(word);
}
