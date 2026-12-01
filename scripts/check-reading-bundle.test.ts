import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIMIT, artFiles, checkBundle, pictureFiles } from './check-reading-bundle.mjs';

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
  it('fails when a picture file is missing from the build or from the precache list', () => {
    const files = { 'index.html': 'x', 'pictures/a.svg': '<svg/>' };
    const listed = 's.precacheAndRoute([{url:"pictures/a.svg",revision:"1"}])';
    expect(checkBundle(dist({ ...files, 'sw.js': listed }), ['pictures/a.svg']).problems).toEqual([]);
    expect(checkBundle(dist({ ...files, 'sw.js': 's.precacheAndRoute([])' }), ['pictures/a.svg']).problems).toEqual(['pictures/a.svg is not precached']);
    expect(checkBundle(dist({ 'index.html': 'x', 'sw.js': listed }), ['pictures/a.svg']).problems).toEqual(['pictures/a.svg is not in the build']);
  });
  it('checks the 6 drawn pictures', () => {
    expect(pictureFiles()).toEqual(['hop', 'kick', 'hug', 'jet', 'bin', 'pot'].map((w) => `pictures/${w}.svg`));
  });
  it('checks the 60 page drawings, so each is built and precached', () => {
    const files = artFiles();
    expect(files).toHaveLength(60);
    expect(files).toContain('art/10-is-tom-in-the-box-p6.svg');
    const built = Object.fromEntries([['index.html', 'x'], ['sw.js', 's.precacheAndRoute([])'], ...files.map((f) => [f, '<svg/>'])]);
    expect(checkBundle(dist(built), files).problems).toHaveLength(60);
  });
  it('is not given the review page as a build input', () => {
    expect(readFileSync(new URL('../reading/vite.config.ts', import.meta.url), 'utf8')).not.toContain('sound-review');
  });
});
