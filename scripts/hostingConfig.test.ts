import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Two Hosting sites share one project. A deploy with no --only, or with a bare `--only hosting`, releases both, so a
// Reading deploy could redeploy math.rezzed.ai and the other way round.
const root = (p: string) => new URL(`../${p}`, import.meta.url);
const read = (p: string) => readFileSync(root(p), 'utf8');
const SITES = ['rezzed-mathquest', 'rezzed-reading'];

/** The `firebase deploy` commands in a shell line, each as its own text. `emulators:start` and `emulators:exec` are not deploys. */
export function deployCommands(line: string): string[] {
  return line
    .split(/&&|\|\||;|\|/)
    .map((c) => c.trim())
    .filter((c) => /(^|\s)(npx\s+(\S+\s+)*?)?firebase(-tools(@\S+)?)?\s+(--\S+(\s+(?!deploy(\s|$))[^-\s]\S*)?\s+)*deploy(\s|$)/.test(c));
}

/** What is wrong with one deploy command. [] means it names its targets and every hosting target names a site. */
export function deployProblems(command: string): string[] {
  const only = [...command.matchAll(/--only(?:\s+|=)(?:"([^"]*)"|'([^']*)'|(\S+))/g)].map((m) => m[1] ?? m[2] ?? m[3]!);
  if (!only.length) return [`no --only, so it deploys every site: ${command}`];
  return only
    .flatMap((o) => o.split(','))
    .filter((t) => t === 'hosting' || (t.startsWith('hosting:') && !SITES.includes(t.slice('hosting:'.length))))
    .map((t) => `"${t}" does not name a site: ${command}`);
}

function repoCommands(): string[] {
  const scripts = Object.values((JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts);
  const workflows = readdirSync(root('.github/workflows/'))
    .filter((f) => /\.ya?ml$/.test(f))
    .flatMap((f) =>
      read(`.github/workflows/${f}`)
        .replace(/\\\n\s*/g, ' ')
        .split('\n')
        .filter((l) => !/^\s*#/.test(l))
        .map((l) => l.replace(/^\s*(- )?run:\s*[|>]?-?/, '')),
    );
  return [...scripts, ...workflows].flatMap(deployCommands);
}

describe('firebase.json hosting', () => {
  const hosting = (JSON.parse(read('firebase.json')) as { hosting: unknown }).hosting as { site?: string; public?: string; headers?: unknown }[];

  it('has one entry per site, each with its own public folder', () => {
    expect(Array.isArray(hosting)).toBe(true);
    expect(hosting.map((h) => [h.site, h.public])).toEqual([
      ['rezzed-mathquest', 'dist'],
      ['rezzed-reading', 'reading/dist'],
    ]);
  });

  it('serves both sites with the same headers and rewrites', () => {
    const [math, reading] = hosting.map(({ site: _s, public: _p, ...rest }) => rest);
    expect(reading).toEqual(math);
  });
});

describe('deploy commands', () => {
  it('finds the deploys in package.json and the workflows', () => {
    expect(repoCommands().length).toBeGreaterThanOrEqual(3);
  });

  it('every one names its targets, and every hosting target names a site', () => {
    expect(repoCommands().flatMap(deployProblems)).toEqual([]);
  });

  // A checkout with no .firebaserc has no active project, so a script that does not name one fails there.
  it('every package.json deploy, and release:min-version, names the project rezzed-mathquest', () => {
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
    const commands = Object.values(scripts).flatMap(deployCommands);
    expect(commands.length).toBeGreaterThanOrEqual(2);
    commands.push(scripts['release:min-version']!);
    expect(commands.filter((c) => !/--project(\s+|=)rezzed-mathquest(\s|$)/.test(c))).toEqual([]);
  });

  it('refuses a deploy with no --only', () => {
    for (const c of ['firebase deploy', 'npx firebase-tools@latest deploy --project x', 'firebase --project x deploy']) {
      expect(deployCommands(c).flatMap(deployProblems), c).toHaveLength(1);
    }
  });

  it('refuses a bare hosting target or an unknown site', () => {
    for (const c of ['firebase deploy --only hosting', 'firebase deploy --only functions,hosting', 'firebase deploy --only=hosting', 'firebase deploy --only hosting:other']) {
      expect(deployCommands(c).flatMap(deployProblems), c).toHaveLength(1);
    }
  });

  it('passes a named site, rules alone, and the emulator commands', () => {
    expect(deployCommands('npm run build && firebase deploy --only hosting:rezzed-reading').flatMap(deployProblems)).toEqual([]);
    expect(deployCommands('firebase deploy --only firestore:rules --project x').flatMap(deployProblems)).toEqual([]);
    expect(deployCommands('firebase emulators:start --only auth,firestore,hosting')).toEqual([]);
    expect(deployCommands('firebase emulators:exec --only firestore "vitest run"')).toEqual([]);
  });
});
