import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOOKS, wordText } from './books';
import { planPauses } from '../engine/pauses';
import { newCard } from '../engine/cards';
import pictures from './pictures.json';
import sentences from './sentences.fixture.json';

// Story JSON integrity (PDR 4.3, plan D9). ART_DIR points the art checks at another copy of the 18 SVGs.
const ART = process.env.ART_DIR ?? new URL('../../public/art', import.meta.url).pathname;
const CAST = ['Max', 'Dr', 'Snooze', 'Rex', 'Zip', 'Kip', 'Pip', 'Ted', 'Tom', '{HERO}'];
/** Capitalized only because they start a sentence. */
const OPENERS = ['I', 'A', 'It', 'Kick', 'Hop', 'Yuk'];
const SIGHT = ['i', 'am', 'is', 'the', 'a', 'it', 'in', 'on', 'got', 'had', 'can'];
const pics = pictures as Record<string, { kind: string; value?: string; file?: string }>;

const bare = (s: string) => s.replace(/[^\p{L}{}]/gu, '');

describe('books', () => {
  it('are books 1, 2 and 9, stage 0, 6 pages each', () => {
    expect(BOOKS.map((b) => b.id)).toEqual(['01-rex-can-hop', '02-max-can-kick', '09-hop-kip-hop']);
    for (const b of BOOKS) expect([b.stage, b.pages.length, Boolean(b.cover.villainLine), b.cover.art in {}]).toEqual([0, 6, true, false]);
  });

  it('match the supplied sentences word for word and mark for mark', () => {
    const supplied = sentences as Record<string, { title: string; sentences: string[] }>;
    for (const b of BOOKS) {
      expect(b.title).toBe(supplied[b.id]!.title);
      expect(b.pages.map((p) => p.tokens.map((t) => t.text).join(' '))).toEqual(supplied[b.id]!.sentences);
    }
  });

  it('pause only on pictured words, never a sight word, each with 2 other pictured distractors', () => {
    for (const t of BOOKS.flatMap((b) => b.pages.flatMap((p) => p.tokens)).filter((x) => x.pausable)) {
      const choices = [t.wordId!, ...t.distractors!];
      expect(t.wordId, t.text).toBe(`w-${bare(t.text).toLowerCase()}`);
      expect(SIGHT, t.text).not.toContain(wordText(t).toLowerCase());
      expect(new Set(choices).size, t.text).toBe(3);
      for (const w of choices) expect(pics[w], `${t.text}: ${w}`).toBeDefined();
    }
  });

  it('draw every picture entry', () => {
    for (const [word, p] of Object.entries(pics)) {
      expect(word).toMatch(/^w-[a-z]{1,12}$/);
      expect(p.kind === 'emoji' ? Boolean(p.value) : existsSync(new URL(`../../public/${p.file}`, import.meta.url)), word).toBe(true);
    }
  });

  it('name only the cast or {HERO}', () => {
    for (const b of BOOKS) {
      const words = [b.title, b.cover.villainLine, ...b.pages.flatMap((p) => p.tokens.map((t) => t.text))].join(' ').split(/[\s]+/);
      const names = words.map(bare).filter((w) => /^(\p{Lu}|\{)/u.test(w) && !OPENERS.includes(w));
      expect(names.filter((n) => !CAST.includes(n) && !['Can', 'Zzz'].includes(n)), b.id).toEqual([]);
    }
  });

  it('never plan 2 pauses on one page', () => {
    const cards = Object.fromEntries(Object.keys(pics).map((w) => [w, { ...newCard(w, 0), stats: { pauses: 1, firstTry: 1, afterTryAgain: 0, afterHelp: 0, noTap: 0 } }]));
    for (const b of BOOKS) {
      const plan = planPauses(b.pages, cards);
      expect(new Set(plan.map((p) => p.page)).size, b.id).toBe(plan.length);
    }
  });
});

describe('page art', () => {
  it('has one file for each page', () => {
    expect(readdirSync(ART).filter((f) => f.endsWith('.svg')).sort()).toEqual(BOOKS.flatMap((b) => b.pages.map((p) => p.art)).sort());
  });

  it('never says the sentence’s last word in a label, title or description', () => {
    const said: string[] = [];
    for (const b of BOOKS) {
      for (const p of b.pages) {
        const svg = readFileSync(`${ART}/${p.art}`, 'utf8');
        const last = bare(p.tokens.at(-1)!.text);
        const labels = [...svg.matchAll(/aria-label="([^"]*)"|<(?:title|desc)[^>]*>([^<]*)</g)].map((m) => m[1] ?? m[2]!);
        if (labels.some((l) => new RegExp(`\\b${last}\\b`, 'i').test(l))) said.push(`${p.art}: ${last}`);
      }
    }
    expect(said).toEqual([]);
  });

  it('needs no web font but Bangers', () => {
    for (const f of readdirSync(ART)) expect(readFileSync(`${ART}/${f}`, 'utf8'), f).not.toMatch(/Fredoka|@import|<image/);
  });
});

describe('pausable words (VECTOR ruling, 2026-11-29)', () => {
  const tokens = (b: (typeof BOOKS)[number]) => b.pages.flatMap((p) => p.tokens);

  it('never pause on hop, kick or hug: an action has no clear still picture', () => {
    const paused = BOOKS.flatMap(tokens).filter((t) => t.pausable).map((t) => t.wordId);
    expect(paused.filter((w) => ['w-hop', 'w-kick', 'w-hug'].includes(w!))).toEqual([]);
  });

  it('keep at least 2 pausable words in every book', () => {
    for (const b of BOOKS) expect(new Set(tokens(b).filter((t) => t.pausable).map((t) => t.wordId)).size, b.id).toBeGreaterThanOrEqual(2);
  });

  it('offer no bun or bag picture', () => {
    const offered = BOOKS.flatMap(tokens).flatMap((t) => t.distractors ?? []);
    expect(offered.filter((w) => w === 'w-bun' || w === 'w-bag')).toEqual([]);
    expect(Object.keys(pics).filter((w) => w === 'w-bun' || w === 'w-bag')).toEqual([]);
  });
});
