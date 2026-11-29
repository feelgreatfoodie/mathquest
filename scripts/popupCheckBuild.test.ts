import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The real `build:reading` steps into a temp folder: the popup check page is built beside the kid app, and the kid
// service worker neither precaches it nor answers for it.
const out = mkdtempSync(join(tmpdir(), 'rq-popup-'));
let files: string[] = [];
let sw = '';

beforeAll(() => {
  const script = (JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }).scripts['build:reading']!;
  const builds = script.split('&&').map((s) => s.trim()).filter((s) => s.startsWith('vite build '));
  for (const b of builds) {
    const r = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', ...b.split(/\s+/).slice(1), '--outDir', out], { encoding: 'utf8', env: { ...process.env, NODE_ENV: 'production', VITE_DATA_MODE: 'local', APP_BUILD: '1', APP_SHA: 'testsha' } });
    if (r.status !== 0) throw new Error(`${b}\n${r.stderr}`);
  }
  files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => relative(out, join(d.parentPath, d.name)));
  sw = readFileSync(join(out, 'sw.js'), 'utf8');
}, 120_000);
afterAll(() => rmSync(out, { recursive: true, force: true }));

const precached = () => [...sw.matchAll(/url:"([^"]+)"/g)].map((m) => m[1]!);

describe('popup check build', () => {
  it('has the page and its own assets', () => {
    expect(existsSync(join(out, 'popup-check/index.html'))).toBe(true);
    expect(files.filter((f) => f.startsWith('assets/popup-check/')).length).toBeGreaterThan(0);
    expect(readFileSync(join(out, 'popup-check/index.html'), 'utf8')).not.toMatch(/manifest|registerSW/i);
  });

  it('keeps the kid app, and the precache lists no popup-check file', () => {
    expect(precached()).toContain('index.html');
    expect(precached().filter((u) => u.includes('popup-check'))).toEqual([]);
  });

  it('denies the kid navigation fallback for /popup-check/', () => {
    const list = /denylist:\[([^\]]*)\]/.exec(sw)![1]!;
    const denied = (path: string) => [...list.matchAll(/\/((?:\\.|[^/\\])+)\//g)].some((m) => new RegExp(m[1]!).test(path));
    expect([denied('/popup-check/'), denied('/popup-check/index.html'), denied('/__/auth/handler'), denied('/'), denied('/index.html')]).toEqual([true, true, true, false, false]);
  });

  it('is linked from no kid file', () => {
    const kid = files.filter((f) => !f.includes('popup-check') && f !== 'sw.js' && /\.(js|css|html|json|webmanifest)$/.test(f));
    expect(kid.filter((f) => readFileSync(join(out, f), 'utf8').includes('popup-check'))).toEqual([]);
  });
});
