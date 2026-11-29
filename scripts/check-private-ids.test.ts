import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain .mjs script, no types
import { STDIN_IDLE_MS, hashToken, loadNames, parseHashes, readStdin, scanDiff, scanText } from './check-private-ids.mjs';

// Every value below is made up. The real list holds hashes only (scripts/private-id-hashes.txt).
const FAKE_KID = 'a1b2c3d4e5f60718293a';
const FAKE_FAMILY = 'Zy9Xw8Vu7Ts6Rq5Pn4Mm3Lk2Jh1';
const hashes = parseHashes(
  [`${hashToken(FAKE_KID)}  kid doc id`, `${hashToken(FAKE_FAMILY)}  family id`, `${hashToken('pip')}  first name`].join('\n'),
);

const diff = (path: string, ...added: string[]) =>
  [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, `@@ -0,0 +1,${added.length} @@`, ...added.map((l) => `+${l}`)].join('\n');

describe('scanDiff', () => {
  it('passes a clean diff', () => {
    expect(scanDiff(diff('src/a.ts', 'const x = 1;', 'const y = "kid_123";'), hashes)).toEqual([]);
  });
  it('finds a kid id, a family id and a name, with the file and line and no token', () => {
    const found = scanDiff(diff('src/a.ts', 'ok', `const id = '${FAKE_KID}';`, `// family ${FAKE_FAMILY}`, 'name: PIP'), hashes);
    expect(found.map((f: { label: string; line: number }) => [f.label, f.line])).toEqual([['kid doc id', 2], ['family id', 3], ['first name', 4]]);
    expect(JSON.stringify(found)).not.toContain(FAKE_KID);
  });
  it('finds an id inside a path or a path-like string', () => {
    expect(scanDiff(diff(`.private-eval/cards-${FAKE_KID}.json`, 'x'), hashes)[0]?.label).toBe('kid doc id');
    expect(scanDiff(diff('src/a.ts', `families/${FAKE_FAMILY}/kids/x`), hashes)).toHaveLength(1);
  });
  it('ignores removed lines and context lines', () => {
    const d = ['diff --git a/f b/f', '--- a/f', '+++ b/f', '@@ -1,2 +1,1 @@', `-${FAKE_KID}`, ` ${FAKE_FAMILY}`, '+fine'].join('\n');
    expect(scanDiff(d, hashes)).toEqual([]);
  });
  it('matches a token as written and in lower case, not as a substring of a longer word', () => {
    expect(scanDiff(diff('f', 'Pip'), hashes)).toHaveLength(1);
    expect(scanDiff(diff('f', 'pipeline'), hashes)).toEqual([]);
  });
});

describe('the real hash list', () => {
  const real = parseHashes(readFileSync(new URL('./private-id-hashes.txt', import.meta.url), 'utf8'));
  it('has hashes with labels and holds no readable value', () => {
    expect(real.size).toBeGreaterThanOrEqual(5);
    for (const [h, label] of real) {
      expect(h).toMatch(/^[0-9a-f]{64}$/);
      expect(label.length).toBeGreaterThan(3);
    }
  });
});

describe('name check (local names file)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'names-test-'));
  const namesFile = join(dir, 'names.txt');
  writeFileSync(namesFile, '# fake names\nZorblat\nQuixa\n');
  const { regex } = loadNames(namesFile);
  const script = new URL('./check-private-ids.mjs', import.meta.url).pathname;
  const run = (args: string[], env: Record<string, string>, input?: string) =>
    spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', input, env: { PATH: process.env.PATH ?? '', ...env } });

  it('finds a name in PR text, case-insensitive, with line and no name', () => {
    const found = scanText('Title\nfine\nPlayed with ZORBLAT today', hashes, regex);
    expect(found).toEqual([{ label: 'private name', file: 'text', line: 3 }]);
    expect(JSON.stringify(found)).not.toMatch(/zorblat/i);
  });
  it('matches a possessive', () => {
    expect(scanText("Quixa's gems", hashes, regex)).toHaveLength(1);
    expect(scanText('Quixa\u2019s gems', hashes, regex)).toHaveLength(1);
  });
  it('does not match inside a longer word', () => {
    expect(scanText('Zorblatian and unQuixable and Quixas', hashes, regex)).toEqual([]);
  });
  it('checks added diff lines and still ids by hash', () => {
    const found = scanDiff(diff('src/a.ts', 'ok', '// for Quixa', `id ${FAKE_KID}`), hashes, regex);
    expect(found.map((f: { label: string; line: number }) => [f.label, f.line])).toEqual([['private name', 2], ['kid doc id', 3]]);
  });
  it('--text fails on a name and the output never contains it', () => {
    const f = join(dir, 'pr.txt');
    writeFileSync(f, 'fix for Zorblat\n');
    const r = run(['--text', f], { MQ_PRIVATE_NAMES: namesFile });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('FAIL private name at pr-text:1');
    expect(r.stdout + r.stderr).not.toMatch(/zorblat/i);
  });
  it('--text passes a clean text', () => {
    const f = join(dir, 'clean.txt');
    writeFileSync(f, 'a clean title\nand body\n');
    const r = run(['--text', f], { MQ_PRIVATE_NAMES: namesFile });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('PASS');
  });
  it('a missing names file warns and exits 0', () => {
    const r = run([], { MQ_PRIVATE_NAMES: join(dir, 'missing.txt') }, diff('src/a.ts', 'Zorblat'));
    expect(r.status).toBe(0);
    expect(r.stderr).toContain('WARNING');
    expect(r.stdout + r.stderr).not.toMatch(/zorblat/i);
  });
});

// A scan that read nothing proves nothing. The checker is copied beside a made-up hash file, so these tests use no real value.
describe('an empty scan never passes', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ids-empty-')));
  const script = join(dir, 'check-private-ids.mjs');
  copyFileSync(new URL('./check-private-ids.mjs', import.meta.url), script);
  writeFileSync(join(dir, 'private-id-hashes.txt'), `${hashToken('zorblat')}  first name\n${hashToken(FAKE_KID)}  kid doc id\n`);
  const names = join(dir, 'names.txt');
  writeFileSync(names, 'Quixa\n');
  const run = (args: string[], input: string, at = script) =>
    spawnSync(process.execPath, [at, ...args], { encoding: 'utf8', input, timeout: 10_000, env: { PATH: process.env.PATH ?? '', MQ_PRIVATE_NAMES: names } });
  const textFile = (body: string) => {
    const f = join(dir, 'text.txt');
    writeFileSync(f, body);
    return f;
  };
  const removalsOnly = ['diff --git a/f b/f', '--- a/f', '+++ b/f', '@@ -1,2 +1,1 @@', '-gone', ' kept'].join('\n');
  const NOTHING = 'check-private-ids FAIL: nothing to scan\n';

  it('control: a planted made-up name in the temporary hash file exits 1, with the same lines as before', () => {
    const r = run([], diff('src/a.ts', 'hello Zorblat'));
    expect([r.status, r.stdout, r.stderr]).toEqual([1, 'check-private-ids FAIL: 1 private value(s) in the diff\n', 'FAIL first name at src/a.ts:1\n']);
  });

  it.each(['', '\n', '  \n\t\n'])('fails on empty or blank input %j, from stdin and from --text', (input) => {
    for (const r of [run([], input), run(['--allow-empty-diff'], input), run(['--text', textFile(input)], '')]) expect([r.status, r.stdout]).toEqual([1, NOTHING]);
  });

  it('fails on a diff with no added line, unless --allow-empty-diff says that is meant', () => {
    const r = run([], removalsOnly);
    expect([r.status, r.stdout]).toEqual([1, NOTHING]);
    const allowed = run(['--allow-empty-diff'], removalsOnly);
    expect([allowed.status, allowed.stdout]).toEqual([0, 'check-private-ids PASS (2 hashes, 1 names): 0 added lines scanned\n']);
  });

  it('still reports a hit in a diff with no added line: a path can name an id', () => {
    const renamed = [`diff --git a/old b/cards-${FAKE_KID}.json`, 'similarity index 100%', 'rename from old', `rename to cards-${FAKE_KID}.json`].join('\n');
    for (const args of [[], ['--allow-empty-diff']]) {
      const r = run(args, renamed);
      expect([r.status, r.stdout]).toEqual([1, 'check-private-ids FAIL: 1 private value(s) in the diff\n']);
    }
  });

  it('passes a delete-only PR as CI sends it: the commit message lines are added lines', () => {
    const r = run([], `${removalsOnly}\n+remove a line\n+\n`);
    expect([r.status, r.stdout]).toEqual([0, 'check-private-ids PASS (2 hashes, 1 names): 2 added lines scanned\n']);
  });

  it('says how many lines it scanned', () => {
    expect(run([], diff('f', 'one', 'two', 'three')).stdout).toBe('check-private-ids PASS (2 hashes, 1 names): 3 added lines scanned\n');
    expect(run(['--text', textFile('a title\nand a body\n')], '').stdout).toBe('check-private-ids PASS (2 hashes, 1 names): 2 lines scanned\n');
  });

  it('runs when called through a symlinked path, and does not exit 0 in silence', () => {
    const link = join(dir, 'link.mjs');
    symlinkSync(script, link);
    const r = run([], '', link);
    expect([r.status, r.stdout]).toEqual([1, NOTHING]);
  });
});

describe('reading stdin cannot hang', () => {
  afterEach(() => vi.useRealTimers());
  const fake = (isTTY = false) => Object.assign(new PassThrough(), { isTTY });

  it('refuses a terminal at once, with the usage line', async () => {
    await expect(readStdin(fake(true))).rejects.toMatchObject({ code: 2, message: expect.stringMatching(/^usage: git diff .*check-private-ids\.mjs/) });
  });

  it('gives up after 30 s with nothing arriving, before the first byte and after one', async () => {
    expect(STDIN_IDLE_MS).toBe(30_000);
    for (const first of [null, '+half a diff\n']) {
      vi.useFakeTimers();
      const stream = fake();
      let failed: unknown = null;
      readStdin(stream).catch((e: unknown) => (failed = e));
      if (first) stream.write(first);
      await vi.advanceTimersByTimeAsync(29_900);
      expect(failed).toBeNull();
      await vi.advanceTimersByTimeAsync(200);
      expect(failed).toMatchObject({ code: 1, message: 'check-private-ids FAIL: nothing arrived on stdin for 30 s' });
    }
  });

  it('reads a slow input whole: the 30 s start again with every chunk', async () => {
    vi.useFakeTimers();
    const stream = fake();
    const read = readStdin(stream);
    for (const chunk of ['+a\n', '+b\n', '+c\n']) {
      await vi.advanceTimersByTimeAsync(20_000);
      stream.write(chunk);
    }
    stream.end();
    await vi.advanceTimersByTimeAsync(0);
    await expect(read).resolves.toBe('+a\n+b\n+c\n');
  });
});

// Inside a hunk the header's line counts say what each line is, so content that looks like a file header is still read.
describe('a hunk line that looks like a header', () => {
  const planted = parseHashes(`${hashToken('zorblat')}  first name`);
  const file = (hunk: string, ...lines: string[]) => ['diff --git a/f.md b/f.md', 'index 1..2 100644', '--- a/f.md', '+++ b/f.md', hunk, ...lines].join('\n');
  const at = (d: string) => scanDiff(d, planted).map((f: { file: string; line: number }) => `${f.file}:${f.line}`);

  it('reads an added line that starts "++ " as added text', () => {
    expect(at(file('@@ -0,0 +7,2 @@', '+fine', '+++ Zorblat'))).toEqual(['f.md:8']);
  });

  it('reads a removed line that starts "-- " as removed, and the added line after it', () => {
    expect(at(file('@@ -3 +3 @@', '--- Zorblat was here', '+++ Zorblat'))).toEqual(['f.md:3']);
    expect(at(file('@@ -3,2 +3,2 @@', '--- old', ' kept', '+++ ZORBLAT'))).toEqual(['f.md:4']);
  });

  it('counts both sides across two hunks and a "No newline" mark, and takes the next file’s headers as headers', () => {
    const two = [file('@@ -1 +1 @@', '-a', '\\ No newline at end of file', '+++ Zorblat', '\\ No newline at end of file', '@@ -9,0 +10 @@', '+++ Zorblat'), 'diff --git a/g b/g', '--- a/zorblat', '+++ b/zorblat', '@@ -0,0 +1 @@', '+x'].join('\n');
    expect(at(two)).toEqual(['f.md:1', 'f.md:10']);
  });

  it('reads a commit message line that starts "++ ", appended after the last hunk', () => {
    expect(scanDiff(`${file('@@ -0,0 +1 @@', '+fine')}\n+subject\n+++ Zorblat\n`, planted)).toHaveLength(1);
  });

  it('reads every line of a --text input, whatever it starts with', () => {
    expect(scanText('title\n++ Zorblat\n-- zorblat\n@@ -1 +1 @@\n+++ b/Zorblat', planted).map((f: { line: number }) => f.line)).toEqual([2, 3, 5]);
  });
});

// The CI step itself, run as GitHub runs it (bash -e), in a made-up repository.
describe('the workflow’s private-id step', () => {
  const step = /- name: No private ids in the PR\n(?:.*\n)*? +run: \|\n((?: {10}.*\n)+)/.exec(readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8'))![1]!;
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ids-step-')));
  const env = { PATH: process.env.PATH ?? '', HOME: dir, GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@example.com', MQ_PRIVATE_NAMES: join(dir, 'names.txt') };
  const sh = (cmd: string) => spawnSync('bash', ['-e', '-c', cmd], { cwd: dir, encoding: 'utf8', env, timeout: 20_000 });
  mkdirSync(join(dir, 'scripts'));
  copyFileSync(new URL('./check-private-ids.mjs', import.meta.url), join(dir, 'scripts/check-private-ids.mjs'));
  writeFileSync(join(dir, 'scripts/private-id-hashes.txt'), `${hashToken('zorblat')}  first name\n`);
  writeFileSync(join(dir, 'names.txt'), 'Quixa\n');
  const made = sh(
    [
      'git init -q -b main . && git add -A && git commit -qm base && git update-ref refs/remotes/origin/main HEAD',
      // A base with no shared history: `git diff base...HEAD` fails, and `git log base..HEAD` still works.
      'git update-ref refs/remotes/origin/unrelated "$(git commit-tree -m other "$(git mktree </dev/null)")"',
      'echo "a clean line" > a.txt && git add a.txt && git commit -qm "a clean change"',
    ].join(' && '),
  );
  const run = (base: string) => sh(step.replace('${{ github.base_ref }}', base));

  it('passes a clean change', () => {
    expect([made.status, run('main').status]).toEqual([0, 0]);
  });
  it('fails when git log fails, so no commit message goes unscanned in silence', () => {
    mkdirSync(join(dir, 'bin'), { recursive: true });
    // A git whose `log` fails and whose other commands work.
    writeFileSync(join(dir, 'bin/git'), `#!/bin/sh\n[ "$1" = log ] && { echo "fatal: made-up log failure" >&2; exit 128; }\nexec ${sh('command -v git').stdout.trim()} "$@"\n`, { mode: 0o755 });
    const r = sh(`export PATH="${join(dir, 'bin')}:$PATH"\n${step.replace('${{ github.base_ref }}', 'main')}`);
    expect(r.stderr).toContain('made-up log failure');
    expect(r.status).not.toBe(0);
  });
  it.each(['unrelated', 'no-such-branch'])('fails when git cannot diff against %s', (base) => {
    const r = run(base);
    expect(r.stderr).toMatch(/fatal:/);
    expect(r.status).not.toBe(0);
  });
});
