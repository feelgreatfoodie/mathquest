import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIMIT, checkBundle } from './check-reading-bundle.mjs';

// Reading's bundle (plan D10, D12): under 400 KB gzipped, art, pictures, sounds and fonts apart; no review page.
const dist = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'rq-'));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
};

describe('check-reading-bundle', () => {
  it('passes a small bundle and does not count art or sounds', () => {
    const big = randomBytes(LIMIT).toString('base64');
    const r = checkBundle(dist({ 'index.html': '<p>', 'assets/a.js': 'x', 'art/p.svg': big, 'sounds/h.mp3': big }));
    expect([r.problems, r.bytes < 200]).toEqual([[], true]);
  });
  it('fails over 400 KB gzipped, on the review page, and with nothing built', () => {
    expect(checkBundle(dist({ 'assets/a.js': randomBytes(LIMIT).toString('base64') })).problems).toHaveLength(1);
    expect(checkBundle(dist({ 'index.html': 'x', 'sound-review.html': 'x' })).problems).toEqual(['sound-review.html is in the build']);
    expect(checkBundle(dist({})).problems).toHaveLength(1);
  });
  it('is not given the review page as a build input', () => {
    expect(readFileSync(new URL('../reading/vite.config.ts', import.meta.url), 'utf8')).not.toContain('sound-review');
  });
});
