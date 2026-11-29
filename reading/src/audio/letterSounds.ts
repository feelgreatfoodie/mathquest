// Letter-sound clips (plan D12). reading/public/sounds/manifest.json maps a letter or digraph to a file. No manifest and no
// file are normal: the letters then light in silence. The sounds are never blended and no voice says the word: the child does.

export type Sounds = Record<string, string>;
const DIGRAPHS = ['sh', 'ch', 'th', 'ck'];
/** Each sound: lit for 1 s, then 0.4 s dark before the next. */
export const LIT_MS = 1000;
export const DARK_MS = 400;

const MANIFEST_MS = 1000;

/** A manifest that takes over 1 s counts as none: the help cannot wait for it. */
export async function loadSounds(get: typeof fetch = fetch): Promise<Sounds> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = async () => {
    const res = await get('/sounds/manifest.json');
    return res.ok ? ((await res.json()) as Sounds) : {};
  };
  try {
    return await Promise.race([read(), new Promise<Sounds>((r) => (timer = setTimeout(() => r({}), MANIFEST_MS)))]);
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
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
  wait: (ms: number) => Promise<void>;
}

/**
 * Sounds the first `count` segments in turn. `cancelled` is asked before every light and clip: once it is true, nothing more
 * happens.
 */
export async function spell(word: string, sounds: Sounds, out: SpellOut, count = Infinity, cancelled: () => boolean = () => false): Promise<void> {
  const parts = segments(word).slice(0, count);
  for (const [i, part] of parts.entries()) {
    if (i) await out.wait(DARK_MS);
    if (cancelled()) return;
    out.light(i);
    const file = sounds[part];
    await Promise.all([out.wait(LIT_MS), file ? out.play(file).catch(() => undefined) : undefined]);
    if (cancelled()) return;
    out.light(-1);
  }
}
