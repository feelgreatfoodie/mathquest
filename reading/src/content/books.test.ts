import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOOKS, wordText } from './books';
import { planPauses } from '../engine/pauses';
import { newCard } from '../engine/cards';
import pictures from './pictures.json';
import sentences from './sentences.fixture.json';

// Story JSON integrity (PDR 4.3, plan D9). ART_DIR points the art checks at another copy of the 60 SVGs.
const ART = process.env.ART_DIR ?? new URL('../../public/art', import.meta.url).pathname;
const CAST = ['Max', 'Dr', 'Snooze', 'Rex', 'Zip', 'Kip', 'Pip', 'Ted', 'Tom', 'Gus', 'Dot', 'Bud', '{HERO}'];
/** Capitalized only because they start a sentence. */
const OPENERS = ['I', 'A', 'It', 'Kick', 'Hop', 'Yuk', 'Up', 'The', 'Tap', 'Run', 'Is', 'No', 'Yes'];
/** The other capitalized words that are no name, allowed only in the book that says them. */
const CAPPED: Record<string, string[]> = {
  '01-rex-can-hop': ['Can'],
  '02-max-can-kick': ['Can', 'Zzz'],
  '03-zip-the-bot': ['Bot'],
  '04-the-big-red-bus': ['Big', 'Red', 'Bus', 'Zzz'],
  '05-pip-the-pawn': ['Pawn'],
  '06-ted-the-ghost': ['Ghost'],
  '07-the-big-jam': ['Big', 'Jam'],
  '08-up-the-hill': ['Hill', 'Nap'],
  '09-hop-kip-hop': [],
  '10-is-tom-in-the-box': ['Box', 'Zzz'],
};

const IDS = ['01-rex-can-hop', '02-max-can-kick', '03-zip-the-bot', '04-the-big-red-bus', '05-pip-the-pawn', '06-ted-the-ghost', '07-the-big-jam', '08-up-the-hill', '09-hop-kip-hop', '10-is-tom-in-the-box'];
const LATER = IDS.filter((id) => !['01', '02', '09'].includes(id.slice(0, 2)));
const stopTokens = (b: (typeof BOOKS)[number]) => b.pages.flatMap((p, i) => p.tokens.flatMap((x) => (x.pausable ? [{ page: i, token: x }] : [])));
const SIGHT = ['i', 'am', 'is', 'the', 'a', 'it', 'in', 'on', 'got', 'had', 'can'];
const pics = pictures as Record<string, { kind: string; value?: string; file?: string }>;

const bare = (s: string) => s.replace(/[^\p{L}{}]/gu, '');

describe('books', () => {
  it('are the 10 books in order, stage 0, 6 pages each', () => {
    expect(BOOKS.map((b) => b.id)).toEqual(IDS);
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
      expect(names.filter((n) => !CAST.includes(n) && !CAPPED[b.id]!.includes(n)), b.id).toEqual([]);
    }
  });

  it('have no villain line that says a stop word of its book', () => {
    const said = BOOKS.flatMap((b) => {
      const stops = new Set(b.pages.flatMap((p) => p.tokens.filter((t) => t.pausable).map((t) => wordText(t).toLowerCase())));
      return b.cover.villainLine.split(/\s+/).map((w) => bare(w).toLowerCase()).filter((w) => stops.has(w)).map((w) => `${b.id}: ${w}`);
    });
    expect(said).toEqual([]);
  });

  it('stop on the approved words of books 3 to 8 and 10, with their wrong answers, and on nothing else', () => {
    const stops = BOOKS.filter((b) => LATER.includes(b.id)).flatMap((b) => stopTokens(b).map((s) => `${Number(b.id.slice(0, 2))}.${s.page + 1} ${wordText(s.token).toLowerCase()} ${s.token.distractors!.map((w) => w.slice(2)).join(' ')}`));
    expect(stops).toEqual([
      '3.1 bot fox pup', '3.2 jet bin hat', '3.4 bug pup fox',
      '4.1 bin jet net', '4.5 bus box jet',
      '5.5 hat box bug',
      '6.2 pot bin box', '6.3 net bat hat', '6.4 run hop kick', '6.5 net box pot',
      '7.1 cat pup fox', '7.3 pig cat fox',
      '8.2 box pot bus', '8.4 sun pot pig',
      '10.1 cat pup pig', '10.2 box pot bus', '10.4 tub bed pot', '10.5 bed bus pot', '10.6 nap hug hat',
    ]);
    // "Run, run, run!" stops on the first of the 3.
    expect(BOOKS.find((b) => b.id === '06-ted-the-ghost')!.pages[3]!.tokens.map((x) => Boolean(x.pausable))).toEqual([true, false, false]);
  });

  it('stop at most 5 times a book and once a page, with no same word before the stop', () => {
    for (const b of BOOKS.filter((x) => LATER.includes(x.id))) {
      const stops = stopTokens(b);
      expect(stops.length, b.id).toBeLessThanOrEqual(5);
      expect(new Set(stops.map((s) => s.page)).size, b.id).toBe(stops.length);
      for (const s of stops) {
        const tokens = b.pages[s.page]!.tokens;
        expect(tokens.slice(0, tokens.indexOf(s.token)).map((x) => wordText(x).toLowerCase()), b.id).not.toContain(wordText(s.token).toLowerCase());
      }
    }
  });

  it('offer no wrong answer that the page drawing shows (VECTOR E2)', () => {
    // What each stop page's drawing shows.
    const drawn: Record<string, string> = {
      '3.1': 'bot', '3.2': 'bot jet', '3.4': 'bot bug',
      '4.1': 'bin', '4.5': 'bus',
      '5.5': 'pawn crown',
      '6.2': 'ghost pot', '6.3': 'net', '6.4': 'net ghost run', '6.5': 'net ghost',
      '7.1': 'cat', '7.3': 'pig',
      '8.2': 'bike box pup', '8.4': 'sun bike hill pup',
      '10.1': 'cat net', '10.2': 'box', '10.4': 'tub', '10.5': 'bed cat', '10.6': 'cat nap',
    };
    for (const b of BOOKS.filter((x) => LATER.includes(x.id))) {
      for (const s of stopTokens(b)) {
        const key = `${Number(b.id.slice(0, 2))}.${s.page + 1}`;
        expect(drawn[key], key).toBeDefined();
        for (const w of s.token.distractors!) expect(drawn[key]!.split(' '), key).not.toContain(w.slice(2));
      }
    }
  });

  it('stop only on words a 5 year old can decode, each choice with a picture', () => {
    for (const b of BOOKS) {
      for (const { token } of stopTokens(b)) {
        const word = wordText(token).toLowerCase();
        expect(word, b.id).toMatch(/^(sh|ch|th|[b-df-hj-np-tv-z])[aeiou](ck|sh|ch|th|[b-df-hj-np-tv-z])$/);
        for (const w of token.distractors!) expect(w, b.id).not.toBe(token.wordId);
        for (const w of [token.wordId!, ...token.distractors!]) {
          const p = pics[w];
          expect(p?.kind === 'svg' ? existsSync(new URL(`../../public/${p.file}`, import.meta.url)) : Boolean(p?.value), w).toBe(true);
        }
      }
    }
  });

  it('use the approved page of each book as its cover (plan section 4, book 3 by VECTOR)', () => {
    const covers = BOOKS.map((b) => `${Number(b.id.slice(0, 2))} p${b.pages.findIndex((p) => p.art === b.cover.art) + 1}`);
    expect(covers).toEqual(['1 p4', '2 p3', '3 p6', '4 p6', '5 p6', '6 p1', '7 p6', '8 p3', '9 p3', '10 p3']);
  });

  it('use no stop page as the cover of books 3 to 8 and 10', () => {
    for (const b of BOOKS.filter((x) => LATER.includes(x.id))) {
      const at = b.pages.findIndex((p) => p.art === b.cover.art);
      expect(at, b.id).toBeGreaterThanOrEqual(0);
      expect(b.pages[at]!.tokens.some((x) => x.pausable), b.id).toBe(false);
    }
  });

  it('say the approved villain lines', () => {
    expect(BOOKS.filter((b) => LATER.includes(b.id)).map((b) => b.cover.villainLine.replace('Dr. Snooze says: ', ''))).toEqual([
      'no zap today, Zip!',
      'stop right there. Zzz!',
      'sit down, Pip. No win today!',
      'hush, Ted. It is bed time!',
      'no jam! I like it quiet.',
      'that hill is too big. Nap now!',
      'Tom can stay lost. Zzz!',
    ]);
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
  it('has plain drawings: no script, style, animation, use, image, link, data, outside url, label or placeholder', () => {
    const art = readdirSync(ART).filter((f) => f.endsWith('.svg'));
    expect(art).toHaveLength(60);
    const dir = new URL('../../public/pictures', import.meta.url).pathname;
    const tiles = readdirSync(dir).filter((f) => f.endsWith('.svg'));
    expect(tiles).toHaveLength(6);
    for (const f of [...art.map((n) => `${ART}/${n}`), ...tiles.map((n) => `${dir}/${n}`)]) {
      const svg = readFileSync(f, 'utf8');
      expect(svg, f).not.toMatch(/<(script|image|foreignObject|title|desc|style|set|use)\b|<animate|data:|url\((?!["']?#)|\son[a-z]+=|href=(?!["']#)|\{HERO|\{[A-Z]|aria-|\srole=/i);
    }
  });

  it('has no id twice, and every id starts with its file name', () => {
    const seen: string[] = [];
    for (const f of readdirSync(ART).filter((x) => x.endsWith('.svg'))) {
      for (const [, id] of readFileSync(`${ART}/${f}`, 'utf8').matchAll(/\sid="([^"]*)"/g)) {
        expect(id, f).toContain(f.slice(0, -4));
        seen.push(id!);
      }
    }
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('keeps the pawn’s head inside the drawing on page 4 of book 5', () => {
    const svg = readFileSync(`${ART}/05-pip-the-pawn-p4.svg`, 'utf8');
    const [, y, scale] = /translate\(145 (\d+)\) scale\(([\d.]+)/.exec(svg)!;
    // The head: a circle at y -84 with radius 20.
    expect(Number(y) + (-84 - 20) * Number(scale)).toBeGreaterThanOrEqual(0);
  });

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

  const ACTIONS = ['w-hop', 'w-kick', 'w-hug'];

  it('pause on hop, kick and hug, each with its own drawn picture (Flynn, 2026-11-29)', () => {
    const stops = BOOKS.flatMap((b) => b.pages.flatMap((p, i) => p.tokens.filter((t) => t.pausable && ACTIONS.includes(t.wordId!)).map((t) => `${b.id.slice(0, 2)} p${i + 1} ${t.text} ${t.distractors!.join(' ')}`)));
    expect(stops).toEqual([
      '01 p4 hop. w-run w-kick',
      '02 p3 kick. w-hug w-nap',
      '02 p4 Kick, w-run w-hop',
      '02 p4 kick! w-run w-hop',
      '02 p6 hug. w-nap w-kick',
      '09 p2 hop w-nap w-kick',
      '09 p5 Hop, w-run w-kick',
      '09 p5 hop! w-run w-kick',
    ]);
    for (const w of ACTIONS) expect(pics[w], w).toEqual({ kind: 'svg', file: `pictures/${w.slice(2)}.svg` });
  });

  it('pause at most once on "Kick, Max, kick!" and on "Hop, Kip, hop!"', () => {
    // A device with no cards, every word paused before, every word learned, and only this page's word new.
    const deck = (change: (w: string) => object) => Object.fromEntries(Object.keys(pics).map((w) => [w, { ...newCard(w, 0), ...change(w) }]));
    const seen = { stats: { pauses: 1, firstTry: 1, afterTryAgain: 0, afterHelp: 0, noTap: 0 } };
    for (const [id, page, word] of [['02-max-can-kick', 3, 'w-kick'], ['09-hop-kip-hop', 4, 'w-hop']] as const) {
      const pages = BOOKS.find((b) => b.id === id)!.pages;
      expect(pages[page]!.tokens.filter((t) => t.pausable)).toHaveLength(2);
      const decks = { none: {}, seen: deck(() => seen), learned: deck(() => ({ ...seen, learned: true })), wordNew: deck((w) => (w === word ? {} : seen)) };
      // The page on its own too, so nothing else in the book competes for the pause.
      for (const [name, cards] of Object.entries(decks)) {
        for (const from of [0, 2]) {
          expect(planPauses(pages, cards, from).filter((p) => p.page === page).length, `${id} ${name} ${from}`).toBeLessThanOrEqual(1);
          expect(planPauses([pages[page]!], cards, from), `${id} page alone ${name} ${from}`).toHaveLength(1);
        }
      }
    }
  });

  it('never show a drawn answer as the only drawing: at least 1 wrong answer is drawn too', () => {
    const lone = BOOKS.flatMap((b) => tokens(b).filter((t) => t.pausable && pics[t.wordId!]!.kind === 'svg' && !t.distractors!.some((w) => pics[w]!.kind === 'svg')).map((t) => `${b.id} ${t.text}`));
    expect(lone).toEqual([]);
  });

  it('have picture files that are plain shapes: no text, image, script, style, font or link', () => {
    const files = Object.values(pics).filter((p) => p.kind === 'svg').map((p) => p.file!);
    expect(files.sort()).toEqual(['bin', 'hop', 'hug', 'jet', 'kick', 'pot'].map((w) => `pictures/${w}.svg`));
    for (const f of files) {
      const url = new URL(`../../public/${f}`, import.meta.url);
      expect(existsSync(url), f).toBe(true);
      expect(readFileSync(url, 'utf8'), f).not.toMatch(/<(text|image|script|style|title|desc|use|foreignObject)\b|href=|font|url\(|aria-label/i);
    }
  });

  it('keep at least 2 pausable words in every book but Pip the Pawn, which has 1 (R1c)', () => {
    for (const b of BOOKS) expect(new Set(tokens(b).filter((t) => t.pausable).map((t) => t.wordId)).size, b.id).toBeGreaterThanOrEqual(b.id === '05-pip-the-pawn' ? 1 : 2);
  });

  it('offer no bun or bag picture', () => {
    const offered = BOOKS.flatMap(tokens).flatMap((t) => t.distractors ?? []);
    expect(offered.filter((w) => w === 'w-bun' || w === 'w-bag')).toEqual([]);
    expect(Object.keys(pics).filter((w) => w === 'w-bun' || w === 'w-bag')).toEqual([]);
  });
});
