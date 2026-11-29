// Letter-sound takes for Reading Quest (plan D12): Google Cloud TTS, Chirp 3 HD, IPA in a <phoneme> tag, 3 takes a sound,
// into reading/sound-takes/ (gitignored). Only IPA text goes to the cloud.
//   node scripts/gen-sounds.ts          dry run: prints every request and calls nothing
//   node scripts/gen-sounds.ts --live   calls the API. Needs the API enabled and GOOGLE_TTS_TOKEN (an access token).
// --live is R1b-3 work: enable the API with a 5 USD cap and make one call first. Long sounds are held and stop sounds are
// cut by hand from the takes.
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const TAKES = 3;
const URL_ = 'https://texttospeech.googleapis.com/v1/text:synthesize';
const VOICES = ['en-US-Chirp3-HD-Aoede', 'en-US-Chirp3-HD-Kore', 'en-US-Chirp3-HD-Leda'];

/** Letter or digraph to IPA. Continuous sounds carry a length mark; a, e, i, o, u are the short vowels. */
export const SOUNDS: Record<string, string> = {
  a: 'æ', b: 'b', c: 'k', d: 'd', e: 'ɛ', f: 'fː', g: 'ɡ', h: 'h', i: 'ɪ', j: 'dʒ', k: 'k', l: 'lː', m: 'mː', n: 'nː', o: 'ɑ',
  p: 'p', q: 'kw', r: 'ɹː', s: 'sː', t: 't', u: 'ʌ', v: 'vː', w: 'w', x: 'ks', y: 'j', z: 'zː', sh: 'ʃː', ch: 'tʃ', th: 'θː', ck: 'k',
};

export function requests() {
  return Object.entries(SOUNDS).flatMap(([sound, ipa]) =>
    Array.from({ length: TAKES }, (_, i) => ({
      file: `${sound}-${i + 1}.mp3`,
      body: {
        input: { ssml: `<speak><phoneme alphabet="ipa" ph="${ipa}">${ipa}</phoneme></speak>` },
        voice: { languageCode: 'en-US', name: VOICES[i]! },
        audioConfig: { audioEncoding: 'MP3' },
      },
    })),
  );
}

export async function run(args: string[], io = { fetch: globalThis.fetch, log: (s: string) => console.log(s) }): Promise<void> {
  if (!args.includes('--live')) {
    io.log(`dry run: ${requests().length} requests to ${URL_}, nothing is called`);
    for (const r of requests()) io.log(`${r.file} ${r.body.voice.name} ${r.body.input.ssml}`);
    return;
  }
  const token = process.env.GOOGLE_TTS_TOKEN;
  if (!token) throw new Error('--live needs GOOGLE_TTS_TOKEN');
  mkdirSync('reading/sound-takes', { recursive: true });
  for (const r of requests()) {
    const res = await io.fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-goog-user-project': 'rezzed-mathquest' }, body: JSON.stringify(r.body) });
    if (!res.ok) throw new Error(`${r.file}: ${res.status} ${await res.text()}`);
    writeFileSync(`reading/sound-takes/${r.file}`, Buffer.from(((await res.json()) as { audioContent: string }).audioContent, 'base64'));
    io.log(`wrote ${r.file}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await run(process.argv.slice(2));
