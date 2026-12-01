import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Reading shares a few Math Quest modules through the `@mq` alias. Anything else under src/ can pull in a Math Quest
// write (firestoreRepo, the outbox, App's outbox replay), so this walks Reading's import graph from main.tsx and fails
// on any src/ file outside the list.
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const ENTRY = resolve(ROOT, 'reading/src/main.tsx');

/** The plan's Q2 table plus what those files import themselves. */
const ALLOWED = new Set([
  'src/firebase.ts',
  'src/appCheck.ts',
  'src/data/deviceId.ts',
  'src/data/deviceKids.ts',
  'src/data/deviceTiles.ts',
  'src/data/signin2.ts',
  'src/data/versionGate.ts',
  'src/version.ts',
  'src/ui/early/PicturePad.tsx',
  'src/ui/early/useSpeech.ts',
  'src/ui/sprites.tsx',
  'src/ui/itemSprites.ts',
  'src/ui/KeyGlyph.tsx',
  'src/ui/PinPad.tsx', // Math Quest's digit passcode pad: the same dots, shake and error line
  'src/ui/Keypad.tsx', // the keys PinPad renders
  'src/ui/early/HoldButton.tsx', // the Rack button's hold: Math Quest's timing and drift rules. It writes nothing
  'src/ui/early/sounds.ts', // HoldButton's rising tone, which Reading's mute silences. WebAudio only
]);

/** Named in the plan as never importable: each can write a kid's data. */
const FORBIDDEN = /^src\/(data\/(firestoreRepo|outbox)|App)\.tsx?$|^src\/game\//;

/** Every module a file names: static imports, re-exports, side-effect imports and import(). Comments are skipped. */
function specifiers(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1');
  const found = code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)(['"])([^'"]+)\1/gm);
  return [...found].map((m) => m[2]!);
}

function resolveLocal(spec: string, from: string): string | null {
  const bare = spec.replace(/\?.*$/, '');
  let base: string;
  if (bare.startsWith('@mq/')) base = resolve(ROOT, 'src', bare.slice(4));
  else if (bare.startsWith('.')) base = resolve(dirname(from), bare);
  else return null; // a package
  const hit = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((p) => existsSync(p) && statSync(p).isFile());
  if (!hit) throw new Error(`cannot resolve ${spec} from ${relative(ROOT, from)}`);
  return hit;
}

function walk(entry: string): string[] {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) continue;
    for (const spec of specifiers(readFileSync(file, 'utf8'))) {
      const next = resolveLocal(spec, file);
      if (next) queue.push(next);
    }
  }
  return [...seen].map((f) => relative(ROOT, f).split(sep).join('/'));
}

describe('Reading import graph', () => {
  it('reads every import form', () => {
    const src = "import a from './a';\nexport { b } from \"./b\";\nimport './c';\nconst d = await import('./d');\nimport type {\n  E,\n} from '@mq/e';\n// import './no';\n/* from './no2' */";
    expect(specifiers(src)).toEqual(['./a', './b', './c', './d', '@mq/e']);
  });

  it('reaches only allowed src/ files', () => {
    const mq = walk(ENTRY).filter((f) => f.startsWith('src/'));
    expect(mq.length).toBeGreaterThan(0);
    expect(mq.filter((f) => !ALLOWED.has(f))).toEqual([]);
  });

  it('never reaches firestoreRepo, the outbox, App or game/', () => {
    expect(walk(ENTRY).filter((f) => FORBIDDEN.test(f))).toEqual([]);
  });

  it('would catch them: Math Quest’s own entry reaches all three', () => {
    const files = walk(resolve(ROOT, 'src/main.tsx'));
    for (const f of ['src/data/firestoreRepo.ts', 'src/data/outbox.ts', 'src/App.tsx']) {
      expect(files).toContain(f);
      expect(FORBIDDEN.test(f)).toBe(true);
    }
  });
});
