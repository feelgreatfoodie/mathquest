import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Reading Quest, Read With Me, in local mode: no Firebase, the made-up player Pip, gems on the device. The voice is a stub
 * that reports a boundary and the end at once. R1B2_SHOTS=<dir> writes the screenshots there, and TUNING_SHOTS=<dir> the
 * pause with "?" and the dimmed pause.
 */
const READING = `http://localhost:${Number(process.env.E2E_READING_LOCAL_PORT) || 5196}/`;
const KID = 'local-kid';
const BOOK = '01-rex-can-hop';
const SHOTS = process.env.R1B2_SHOTS ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const TUNING = process.env.TUNING_SHOTS ?? null;
if (TUNING) mkdirSync(TUNING, { recursive: true });
const shoot = async (page: Page, name: string) => {
  const { width, height } = page.viewportSize()!;
  if (TUNING) await page.screenshot({ path: `${TUNING}/${name}-${width}x${height}.png`, animations: 'disabled' });
};
const SIZES = [{ width: 820, height: 1180 }, { width: 1180, height: 820 }];

async function open(page: Page, storage: Record<string, string> = {}) {
  await page.addInitScript((seed) => {
    const w = window as unknown as Record<string, unknown>;
    const said: string[] = [];
    w.__said = said;
    class Utterance {
      onboundary: ((e: { charIndex: number }) => void) | null = null;
      onend: (() => void) | null = null;
      onerror = null;
      lang = '';
      rate = 1;
      pitch = 1;
      volume = 1;
      voice = null;
      constructor(public text: string) {}
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: Utterance });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speak(u: Utterance) {
          said.push(u.text);
          setTimeout(() => {
            u.onboundary?.({ charIndex: 0 });
            u.onend?.();
          }, 0);
        },
        cancel() {},
        getVoices: () => [],
        addEventListener() {},
        removeEventListener() {},
      },
    });
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    }
  }, storage);
  await page.goto(READING);
}

const card = (wordId: string, ladderStep: number) => ({
  wordId, ladderStep, cleanSessionsAtStep: 0, learned: false, firstTryDays: [],
  fsrs: { due: 0, stability: 1, difficulty: 5, elapsed_days: 0, scheduled_days: 1, learning_steps: 0, reps: 1, lapses: 0, state: 2, last_review: 0 },
  stats: { pauses: 1, firstTry: 1, afterTryAgain: 0, afterHelp: 0, noTap: 0 },
});
/** Book 1 with one known word, "run", at the given step. */
const runAt = (step: number) => ({ [`reading:v1:${KID}:cards`]: JSON.stringify({ 'w-run': card('w-run', step) }) });

const gems = (page: Page) => page.getByTestId('gems');
const startBook = async (page: Page) => {
  await page.getByTestId(`book-${BOOK}`).click();
  await page.getByRole('button', { name: 'Read!' }).click();
};
const toPause = (page: Page) => expect(page.getByTestId('pause')).toBeVisible({ timeout: 30_000 });
const word = async (page: Page) => (await page.getByTestId('word-slot').innerText()).replace(/\s/g, '').toLowerCase();
const right = async (page: Page) => page.locator(`[data-testid="choice"][data-word="${await word(page)}"]`).click();
const wrong = async (page: Page, nth = 0) => page.locator(`[data-testid="choice"]:not([data-word="${await word(page)}"])`).nth(nth).click();
const said = (page: Page) => page.evaluate(() => (window as unknown as { __said: string[] }).__said);
/** With the clock installed: runs it until `until` holds. */
async function runUntil(page: Page, until: () => Promise<boolean>, step = 250) {
  for (let i = 0; i < 60_000 / step && !(await until()); i++) await page.clock.runFor(step);
}
/** Installs the clock, opens book 1 and stops at its first pause, under 100 ms after it opened. */
async function atPause(page: Page, storage: Record<string, string>) {
  await page.clock.install();
  await open(page, storage);
  await startBook(page);
  await runUntil(page, async () => (await page.getByTestId('pause').count()) > 0, 100);
  await expect(page.getByTestId('pause')).toHaveAttribute('data-phase', 'ask');
}
const hintButton = (page: Page) => page.getByRole('button', { name: 'Hint' });
const stored = (page: Page, name: string) => page.evaluate((k) => Number(localStorage.getItem(k) ?? 0), `reading:v1:${KID}:${name}`);
/** Answers every pause until the end screen. Resolves with how many it answered. */
async function readThrough(page: Page) {
  for (let answered = 0; ; answered++) {
    await expect(page.getByTestId('pause').or(page.getByTestId('end'))).toBeVisible({ timeout: 30_000 });
    if (await page.getByTestId('end').isVisible()) return answered;
    await right(page);
    await expect(page.getByTestId('pause')).toHaveCount(0, { timeout: 10_000 });
  }
}

test('rack, book, pause, a first try pays 1, a chest of 1 to 3, and the rack shows it saved', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, runAt(0));
  await expect(page.getByTestId('rack')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('slot')).toHaveCount(10);
  await expect(page.locator('.has-book')).toHaveCount(10);
  await expect(gems(page)).toHaveText('0');
  await startBook(page);
  await toPause(page);
  await right(page);
  await expect.poll(() => stored(page, 'gems')).toBe(1);
  await expect(page.getByTestId('pause')).toHaveCount(0, { timeout: 10_000 });
  const answered = 1 + (await readThrough(page));
  await expect(page.getByTestId('word-strip')).toContainText('I read it!');
  await expect.poll(async () => (await stored(page, 'gems')) - answered).toBeGreaterThanOrEqual(1);
  const total = await stored(page, 'gems');
  expect(total - answered, 'the chest').toBeLessThanOrEqual(3);
  await expect(page.getByTestId('end-gems')).toHaveText(`+${total}`, { timeout: 10_000 });
  await page.getByRole('button', { name: 'Rack' }).click();
  await expect(gems(page)).toHaveText(String(total));
  await expect(page.getByTestId('saved')).toHaveText('Saved! ×1');
});

test('a wrong tap dims the tiles for 2 s, then "Try again!", and the right picture then pays 0', async ({ page }) => {
  await atPause(page, runAt(1));
  await wrong(page);
  await expect(page.locator('.choice.dim[aria-disabled="true"]')).toHaveCount(3);
  await page.clock.runFor(1800);
  await page.locator(`[data-testid="choice"][data-word="${await word(page)}"]`).click({ force: true });
  await expect(page.getByTestId('pause')).toHaveAttribute('data-phase', 'dim');
  await expect(page.getByRole('status')).toHaveText('Tap the picture.');
  await page.clock.runFor(300);
  await expect(page.getByRole('status')).toHaveText('Try again!');
  expect((await said(page)).at(-1)).toBe('Try again!');
  await expect(page.locator('.choice.dim')).toHaveCount(0);
  await right(page);
  await expect(page.getByRole('status')).toContainText('You read');
  await page.clock.runFor(2000);
  await expect(page.getByTestId('pause')).toHaveCount(0);
  expect(await stored(page, 'gems')).toBe(0);
});

for (const step of [0, 1, 2, 3, 4]) {
  test(`at ladder step ${step} the pause says nothing for 60 s, shows "?" at 31 s, and a hinted answer pays 0`, async ({ page }) => {
    await atPause(page, runAt(step));
    const target = await word(page);
    const before = await said(page);
    await page.clock.runFor(29_000);
    await expect(hintButton(page)).toHaveCount(0);
    await page.clock.runFor(2000);
    await expect(hintButton(page)).toBeVisible();
    await page.clock.runFor(29_000);
    expect(await said(page)).toEqual(before);
    await expect(page.getByTestId('pause')).toHaveAttribute('data-phase', 'ask');
    await expect(page.locator('.choice.glow')).toHaveCount(0);
    // The second press sounds every letter in turn. With no clips the letters light in silence.
    await hintButton(page).click();
    await hintButton(page).click();
    const seen: string[] = [];
    for (let i = 0; i < 60; i++) {
      await page.clock.runFor(100);
      const lit = await page.locator('.word-slot .lit').allInnerTexts();
      if (lit[0] && seen.at(-1) !== lit[0]) seen.push(lit[0]);
    }
    expect(seen.join('')).toBe(target);
    expect(await said(page)).toEqual(before);
    await right(page);
    await expect(page.getByRole('status')).toHaveText(`You read ${target}!`);
    await expect(hintButton(page)).toHaveCount(0);
    expect((await said(page)).slice(before.length)).toEqual([`You read ${target}!`]);
    await page.clock.runFor(2000);
    expect(await stored(page, 'gems')).toBe(0);
  });
}

for (const size of SIZES) {
  test(`"?" is a big, clear button that moves nothing, with no scroll, at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await atPause(page, runAt(1));
    await page.evaluate(() => document.fonts.ready);
    const places = async () => Promise.all(['.so-far', '[role="status"]', '.tiles'].map((sel) => box(page, sel)));
    const before = await places();
    await page.clock.runFor(31_000);
    await expect(hintButton(page)).toBeVisible();
    expect(await places()).toEqual(before);
    const q = (await hintButton(page).boundingBox())!;
    expect(Math.min(q.width, q.height)).toBeGreaterThanOrEqual(44);
    for (const sel of ['.tiles', '.mute', '[role="status"]', '[data-testid="gems"]', '.so-far']) expect(overlaps(q, await box(page, sel)), `"?" over ${sel}`).toBe(false);
    expect(await hintButton(page).evaluate((el) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el; })).toBe(true);
    await fits(page, 'pause-hint', size);
    await shoot(page, 'pause-hint');
    await wrong(page);
    await expect(page.locator('.choice.dim')).toHaveCount(3);
    await expect(hintButton(page)).toHaveAttribute('aria-disabled', 'true');
    await fits(page, 'pause-dim', size);
    await shoot(page, 'pause-dim');
  });
}

test('a read page turns by itself after 4.5 s, not at 4 s', async ({ page }) => {
  await page.clock.install();
  await open(page, runAt(1));
  await startBook(page);
  await runUntil(page, async () => page.getByRole('button', { name: 'Next page' }).isEnabled(), 50);
  await page.clock.runFor(4000);
  await expect(page.getByTestId('page')).toHaveAttribute('data-page', '1');
  await page.clock.runFor(600);
  await expect(page.getByTestId('page')).toHaveAttribute('data-page', '2');
});

test('the pause shows no page art, opens within 100 ms of the narrator reaching the word', async ({ page }) => {
  await open(page, runAt(1));
  await startBook(page);
  await toPause(page);
  await expect(page.getByTestId('page-art')).toHaveCount(0);
  await expect(page.locator('.art')).toHaveCount(0);
  await expect(page.getByTestId('word-slot')).toBeVisible();
  await expect(page.getByTestId('choice')).toHaveCount(3);
  const ms = await page.evaluate(() => performance.getEntriesByName('reading:pause-open')[0]!.startTime - performance.getEntriesByName('reading:word-reached')[0]!.startTime);
  expect(ms).toBeGreaterThanOrEqual(0);
  expect(ms).toBeLessThan(100);
});

test('offline, a pause shows "+1 waiting" on the stored total; back online it is paid', async ({ page, context }) => {
  test.setTimeout(90_000);
  await open(page, { ...runAt(1), [`reading:v1:${KID}:gems`]: '10' });
  await startBook(page);
  await toPause(page);
  await context.setOffline(true);
  await right(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('reading:v1:pendingAwards'))).toContain('"base":1');
  await expect(page.getByTestId('pause')).toHaveCount(0, { timeout: 10_000 });
  // Back to the rack to see the counter. The other pages of this book have no pause on a first reading of one known word.
  await readThrough(page);
  await page.getByRole('button', { name: 'Rack' }).click();
  await expect(page.getByTestId('waiting')).toContainText('waiting');
  await expect(gems(page)).toHaveText('10');
  await context.setOffline(false);
  await expect(page.getByTestId('waiting')).toHaveCount(0, { timeout: 10_000 });
  await expect(gems(page)).not.toHaveText('10');
});

test('access turned off locks Reading on return to front, and closes the book', async ({ page }) => {
  await open(page, runAt(1));
  await startBook(page);
  await toPause(page);
  await page.evaluate((k) => {
    localStorage.setItem(k, 'off');
    document.dispatchEvent(new Event('visibilitychange'));
  }, `reading:v1:${KID}:access`);
  await expect(page.getByTestId('locked')).toBeVisible();
  await expect(page.getByTestId('pause')).toHaveCount(0);
});

/** No scroll, and the main action wholly on screen. */
async function fits(page: Page, name: string, size: { width: number; height: number }) {
  await page.evaluate(() => document.fonts.ready);
  const bad = await page.evaluate(() => {
    const d = document.documentElement;
    const out: string[] = [];
    if (d.scrollHeight > innerHeight) out.push(`scrollHeight ${d.scrollHeight} > ${innerHeight}`);
    if (d.scrollWidth > innerWidth) out.push(`scrollWidth ${d.scrollWidth} > ${innerWidth}`);
    for (const el of document.querySelectorAll('.primary, button, .story, .panel, h1')) {
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.left < 0 || r.bottom > innerHeight + 0.5 || r.right > innerWidth + 0.5) out.push(`${el.tagName}.${el.className} off screen ${Math.round(r.top)}..${Math.round(r.bottom)} x ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    return out;
  });
  expect(bad, `${name} ${size.width}x${size.height}`).toEqual([]);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${size.width}x${size.height}.png`, animations: 'disabled' });
}

for (const size of SIZES) {
  test(`every screen fits ${size.width}x${size.height}`, async ({ browser }) => {
    test.setTimeout(150_000);
    const context = await browser.newContext({ viewport: size, hasTouch: true });
    const page = await context.newPage();
    await page.clock.install();
    const run = async (until: () => Promise<boolean>) => {
      for (let i = 0; i < 240 && !(await until()); i++) await page.clock.runFor(250);
    };
    await open(page, { ...runAt(1), [`reading:v1:${KID}:gems`]: '42' });
    await expect(page.getByTestId('rack')).toBeVisible({ timeout: 20_000 });
    await fits(page, 'rack', size);

    const lock = page.getByRole('button', { name: 'Grown-ups: hold for 2 seconds' });
    await lock.hover();
    await page.mouse.down();
    await page.clock.runFor(2100);
    await page.mouse.up();
    await expect(page.getByTestId('caps')).toContainText('Full to 15, half to 30');
    await fits(page, 'grownups', size);
    await page.getByRole('button', { name: 'Close' }).click();

    await page.getByTestId(`book-${BOOK}`).click();
    await expect(page.locator('.big-cover svg')).toBeVisible();
    await fits(page, 'cover', size);
    await page.getByRole('button', { name: 'Read!' }).click();
    await expect(page.getByTestId('page-art').locator('svg')).toBeVisible();
    await fits(page, 'page', size);
    await run(async () => (await page.getByTestId('pause').count()) > 0);
    await fits(page, 'pause', size);
    await wrong(page);
    await page.clock.runFor(2100);
    await expect(page.getByRole('status')).toHaveText('Try again!');
    await fits(page, 'try-again', size);
    await right(page);
    // The clock is held here, so a later pause is answered in one step in the page, never by a locator that waits.
    await run(() =>
      page.evaluate(() => {
        const pause = document.querySelector('[data-testid="pause"][data-phase="ask"]');
        const target = pause?.querySelector('[data-testid="word-slot"]')?.textContent?.toLowerCase();
        if (target) pause!.querySelector<HTMLButtonElement>(`[data-word="${target}"]`)?.click();
        return Boolean(document.querySelector('[data-testid="end"]'));
      }),
    );
    await expect(page.getByTestId('end')).toBeVisible({ timeout: 2000 });
    // The count-up, one gem a tick.
    for (let i = 0; i < 30; i++) await page.clock.runFor(130);
    await fits(page, 'end', size);

    await page.evaluate((k) => localStorage.setItem(k, 'off'), `reading:v1:${KID}:access`);
    await page.reload();
    await expect(page.getByTestId('locked')).toBeVisible();
    await fits(page, 'locked', size);
    await context.close();
  });
}

test('the word-to-picture sheet shows every entry', async ({ browser }) => {
  const list = JSON.parse(readFileSync('reading/src/content/pictures.json', 'utf8')) as Record<string, { value?: string; file?: string }>;
  // A drawn picture shows as its file; the sheet has no server, so it is inlined.
  const drawn = (file: string) => `<img width="96" height="96" src="data:image/svg+xml;base64,${readFileSync(`reading/public/${file}`).toString('base64')}">`;
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  const cells = Object.entries(list).map(([w, p]) => `<div><span>${p.file ? drawn(p.file) : p.value}</span><b>${w.slice(2)}</b></div>`).join('');
  await page.setContent(`<meta charset="utf-8"><style>body{margin:20px;display:grid;grid-template-columns:repeat(7,1fr);gap:14px;font-family:system-ui}div{border:3px solid #111;display:flex;flex-direction:column;align-items:center;padding:8px}span{font-size:84px}b{font-size:30px}</style>${cells}`);
  await expect(page.locator('div')).toHaveCount(Object.keys(list).length);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pictures.png` });
  await context.close();
});

test('the end strip lists the words the child tapped (S3)', async ({ page }) => {
  await page.clock.install();
  await open(page, runAt(1));
  await startBook(page);
  const tapped: string[] = [];
  for (;;) {
    await runUntil(page, async () => (await page.locator('[data-testid="pause"][data-phase="ask"], [data-testid="end"]').count()) > 0);
    if (await page.getByTestId('end').count()) break;
    tapped.push(await word(page));
    await right(page);
    await runUntil(page, async () => (await page.getByTestId('pause').count()) === 0);
  }
  expect(tapped.length).toBeGreaterThan(0);
  const chips = await page.locator('.chip').allInnerTexts();
  expect(chips.map((c) => c.toLowerCase())).toEqual(tapped);
});

const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

test('mute sits in the corner on every screen, with its own icon (V1)', async ({ page }) => {
  await page.setViewportSize(SIZES[0]!);
  await open(page, runAt(1));
  const inCorner = async () => {
    const b = await box(page, '.mute');
    const size = page.viewportSize()!;
    expect(Math.min(b.x, size.width - b.x - b.width)).toBeLessThan(24);
    expect(Math.min(b.y, size.height - b.y - b.height)).toBeLessThan(24);
  };
  await expect(page.getByTestId('rack')).toBeVisible({ timeout: 20_000 });
  await inCorner();
  const reader = await page.getByRole('button', { name: 'Read the titles to me' }).innerHTML();
  expect(await page.locator('.mute').innerHTML()).not.toBe(reader);
  await startBook(page);
  await inCorner();
  await toPause(page);
  await inCorner();
});

test('the paused word glows yellow and grows, still for reduced motion (V2)', async ({ page }) => {
  await open(page, runAt(1));
  await startBook(page);
  await toPause(page);
  const look = () =>
    page.getByTestId('word-slot').evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, shadow: s.boxShadow, animation: s.animationName, scale: new DOMMatrix(s.transform).a };
    });
  await expect.poll(async () => (await look()).scale).toBeGreaterThan(1.15);
  const moving = await look();
  expect(moving.bg).toBe('rgb(255, 241, 118)');
  expect(moving.shadow).toContain('rgb(255, 241, 118)');
  expect(moving.animation).toBe('grow');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await look()).animation).toBe('none');
});

test('the pause shows the gem counter, and the gems fly to it (V3)', async ({ page }) => {
  await open(page, { ...runAt(1), [`reading:v1:${KID}:gems`]: '10' });
  await startBook(page);
  await toPause(page);
  await expect(gems(page)).toHaveText('10');
  const counter = await box(page, '[data-testid="gems"]');
  expect(counter.y).toBeLessThan(40);
  await right(page);
  await expect(page.locator('.fly')).toHaveCount(1);
  if (SHOTS) {
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${SHOTS}/pause-right-1024x768.png` });
  }
  await expect(gems(page)).toHaveText('11');
  await expect(page.getByTestId('pause')).toBeVisible();
});

test('in portrait the art panel fits the art, with no half-empty panel (V4)', async ({ page }) => {
  await page.setViewportSize(SIZES[0]!);
  await open(page, runAt(1));
  await startBook(page);
  await expect(page.getByTestId('page-art').locator('svg')).toBeVisible();
  const art = await box(page, '[data-testid="page-art"]');
  expect(art.width / art.height).toBeGreaterThan(2);
  expect(art.width / art.height).toBeLessThan(2.27);
  expect((await box(page, '.page .story')).height).toBeLessThan(400);
});

test('with reduced motion the target tile keeps its outline and nothing on a tile moves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await atPause(page, runAt(1));
  const look = (tile: Locator) => tile.evaluate((el) => ({ animation: getComputedStyle(el).animationName, shadow: getComputedStyle(el).boxShadow }));
  await wrong(page);
  await page.clock.runFor(100);
  await expect(page.locator('.choice.wiggle')).toHaveCount(1);
  expect.soft((await look(page.locator('.choice.wiggle'))).animation, 'wrong tile').toBe('none');
  await page.clock.runFor(2100);
  await right(page);
  await expect(page.locator('.choice.glow')).toHaveCount(1);
  const target = await look(page.locator('.choice.glow'));
  expect(target.animation, 'target tile').toBe('none');
  expect(target.shadow).toContain('rgb(76, 201, 240) 0px 0px 0px 10px');
});

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const size of [...SIZES, { width: 1024, height: 768 }]) {
  test(`the POW leaves "You read ...!" and the sentence readable at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page, { ...runAt(1), [`reading:v1:${KID}:gems`]: '10' });
    await startBook(page);
    await toPause(page);
    await page.evaluate(() => document.fonts.ready);
    // The clock stops here, so the finished pause stays on screen while it is measured.
    await page.clock.install();
    await right(page);
    await expect(page.locator('.pow')).toBeVisible();
    await expect(page.getByRole('status')).toContainText('You read');
    const pow = await box(page, '.pow');
    expect(pow.x).toBeGreaterThanOrEqual(0);
    expect(pow.y).toBeGreaterThanOrEqual(0);
    expect(pow.x + pow.width).toBeLessThanOrEqual(size.width);
    expect(pow.y + pow.height).toBeLessThanOrEqual(size.height);
    for (const selector of ['[role="status"]', '.so-far', '[data-testid="word-slot"]', '[data-testid="gems"]']) {
      expect(overlaps(pow, await box(page, selector)), `POW over ${selector}`).toBe(false);
    }
  });
}

/** With the clock held, opens book 1 and turns to its first covered page. Nothing is said there until the clock runs. */
async function toCovered(page: Page) {
  await startBook(page);
  const next = page.getByRole('button', { name: 'Next page' });
  for (let i = 0; i < 200 && !(await page.getByTestId('art-cover').count()); i++) {
    if (await next.isEnabled()) await next.click();
    else await page.clock.runFor(50);
  }
  await expect(page.getByTestId('art-cover')).toBeVisible();
}

for (const size of SIZES) {
  test(`a page's drawing is covered until its stop is answered, in the same box, at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.clock.install({ time: 0 });
    await open(page, runAt(1));
    await expect(page.getByTestId('rack')).toBeVisible({ timeout: 20_000 });
    await page.clock.pauseAt(60_000);
    await toCovered(page);
    const number = (await page.getByTestId('page').getAttribute('data-page'))!;
    await expect(page.locator('.page-art svg')).toHaveCount(0);
    expect(await page.locator('.page-art').innerHTML()).not.toContain('.svg');
    await fits(page, 'covered', size);
    const covered = await box(page, '.page-art');
    const panel = await box(page, '[data-testid="art-cover"]');

    // A reload in the middle of the book: the new reading covers the page again.
    await page.reload();
    for (let i = 0; i < 40 && !(await page.getByTestId('rack').count()); i++) await page.clock.runFor(250);
    await expect(page.getByTestId('rack')).toBeVisible({ timeout: 20_000 });
    await toCovered(page);
    await expect(page.getByTestId('page')).toHaveAttribute('data-page', number);
    await expect(page.locator('.page-art svg')).toHaveCount(0);

    await runUntil(page, async () => (await page.getByTestId('pause').count()) > 0, 50);
    await right(page);
    await runUntil(page, async () => (await page.getByTestId('pause').count()) === 0, 100);
    await expect(page.getByTestId('page')).toHaveAttribute('data-page', number);
    await expect(page.getByTestId('art-cover')).toHaveCount(0);
    const drawing = page.locator('.page-art > [data-testid="page-art"] > svg');
    await expect(drawing).toHaveCount(1);
    await expect(drawing).toBeVisible();
    const pop = () => page.getByTestId('page-art').evaluate((el) => getComputedStyle(el).animationName);
    expect(await pop()).toBe('pop');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await pop()).toBe('none');
    await fits(page, 'revealed', size);
    expect(await box(page, '.page-art')).toEqual(covered);
    expect(await box(page, '[data-testid="page-art"]')).toEqual(panel);
  });
}

for (const id of ['04-the-big-red-bus', '10-is-tom-in-the-box']) {
  test(`reads ${id} to the end`, async ({ page }) => {
    test.setTimeout(150_000);
    await open(page);
    await page.getByTestId(`book-${id}`).click();
    await page.getByRole('button', { name: 'Read!' }).click();
    expect(await readThrough(page)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Rack' }).click();
    await expect(page.getByTestId(`book-${id}`).getByTestId('saved')).toHaveText('Saved! ×1');
  });
}

for (const size of SIZES) {
  test(`10 saved covers, and the longest sentences with a 12 letter name, fit ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    const ids = ['01-rex-can-hop', '02-max-can-kick', '03-zip-the-bot', '04-the-big-red-bus', '05-pip-the-pawn', '06-ted-the-ghost', '07-the-big-jam', '08-up-the-hill', '09-hop-kip-hop', '10-is-tom-in-the-box'];
    const reads = Object.fromEntries(ids.map((id) => [id, 1]));
    await open(page, { [`reading:v1:${KID}:state`]: JSON.stringify({ readingGemsToday: { date: '', count: 0 }, reads, recentAwardIds: [] }) });
    await expect(page.locator('.has-book svg')).toHaveCount(10, { timeout: 20_000 });
    await expect(page.getByTestId('saved')).toHaveCount(10);
    await expect(page.locator('.zzz')).toHaveCount(0);
    await fits(page, 'rack-10', size);
    // These 3 sentences are written into a page. The pauses with the longest name are in the next test.
    const long = ['Dot can jam on a piano.', 'Zebulonathan and Max had fun.', 'Zebulonathan can fit the bits.'];
    await page.getByTestId('book-10-is-tom-in-the-box').click();
    await page.getByRole('button', { name: 'Read!' }).click();
    await expect(page.getByTestId('page')).toBeVisible();
    for (const [i, sentence] of long.entries()) {
      await page.locator('.story').evaluate((el, text) => el.replaceChildren(...text.split(' ').map((w) => Object.assign(document.createElement('span'), { textContent: `${w} ` }))), sentence);
      await fits(page, `long-${i}`, size);
    }
  });
}

// The longest player name Math Quest takes: src/ui/screens/Parent.tsx:127, the "Player name" input, maxLength={20}.
const NAME_LIMIT = 20;
const LONG_NAME = 'Zebulonathanmaximoss';
const R1C_SHOTS = process.env.R1C_SHOTS ?? null;

for (const size of [...SIZES, { width: 1024, height: 768 }]) {
  // Every word is seeded as paused before, so every book pauses on all of its stops, its longest sentence among them.
  test(`every pause of the 10 books keeps clear of the wallet at ${size.width}x${size.height} with a ${NAME_LIMIT} letter name`, async ({ page }) => {
    test.setTimeout(240_000);
    expect(readFileSync('src/ui/screens/Parent.tsx', 'utf8')).toContain(`id="kid-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={${NAME_LIMIT}}`);
    expect(LONG_NAME).toHaveLength(NAME_LIMIT);
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // Local mode has one made-up player in App.tsx. The dev server's copy of that module gets the long display name, so the
    // name reaches the pause the way any display name does.
    let renamed = false;
    await page.route(/\/src\/App\.tsx(\?|$)/, async (route) => {
      const response = await route.fetch();
      const code = await response.text();
      const body = code.replace(/displayName: ?(["'])Pip\1/, `displayName: "${LONG_NAME}"`);
      renamed ||= body !== code;
      await route.fulfill({ response, body });
    });
    const words = Object.keys(JSON.parse(readFileSync('reading/src/content/pictures.json', 'utf8')) as object);
    const seed = { [`reading:v1:${KID}:cards`]: JSON.stringify(Object.fromEntries(words.map((w) => [w, card(w, 1)]))), [`reading:v1:${KID}:gems`]: '42' };
    await page.clock.install();
    await open(page, seed);
    const bad: string[] = [];
    const heroLines: string[] = [];
    let least = Infinity;
    for (const file of readdirSync('reading/src/content/books').filter((f) => /^\d.*\.json$/.test(f)).sort()) {
      const book = JSON.parse(readFileSync(`reading/src/content/books/${file}`, 'utf8')) as { id: string; pages: { tokens: { pausable?: boolean }[] }[] };
      const stops = book.pages.flatMap((p, i) => (p.tokens.some((t) => t.pausable) ? [i + 1] : []));
      await page.evaluate(() => sessionStorage.removeItem('seeded'));
      await page.goto(READING);
      await expect(page.getByTestId('rack')).toBeVisible({ timeout: 20_000 });
      await page.getByTestId(`book-${book.id}`).click();
      await page.getByRole('button', { name: 'Read!' }).click();
      // A book pauses at most 5 times: book 2 has 6 stops, and its page 2 is the one left out.
      for (const stop of stops.length > 5 ? stops.filter((n) => n !== 2) : stops) {
        const at = `${Number(book.id.slice(0, 2))}.${stop}`;
        await runUntil(page, async () => (await page.getByTestId('pause').count()) > 0, 100);
        await expect(page.getByTestId('pause'), at).toHaveAttribute('data-phase', 'ask');
        await runUntil(page, async () => (await hintButton(page).count()) > 0, 1000);
        await expect(hintButton(page), at).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const line = (await page.locator('.story').innerText()).trim();
        if (line.startsWith(LONG_NAME)) heroLines.push(`${at} ${line.slice(LONG_NAME.length + 1)}`);
        const seen = await page.evaluate(() => {
          const rect = (el: Element) => el.getBoundingClientRect();
          const wallet = document.querySelector('.screen.pause > .wallet')!;
          const slot = document.querySelector('.word-slot')!;
          const buttons = [...document.querySelectorAll('button')];
          const parts = [wallet, document.querySelector('.story')!, document.querySelector('.line')!, ...buttons];
          const out: string[] = [];
          // 3 tiles, the "?", the mute and the Rack.
          if (buttons.length !== 6) out.push(`${buttons.length} buttons, not 6`);
          const d = document.documentElement;
          if (d.scrollHeight > innerHeight || d.scrollWidth > innerWidth) out.push(`scroll ${d.scrollWidth}x${d.scrollHeight}`);
          for (const el of [...parts, slot]) {
            const r = rect(el);
            if (r.top < 0 || r.left < 0 || r.bottom > innerHeight + 0.5 || r.right > innerWidth + 0.5) out.push(`${el.className} off screen`);
          }
          parts.forEach((a, i) => {
            for (const b of parts.slice(i + 1)) {
              const [x, y] = [rect(a), rect(b)];
              if (x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom) out.push(`${a.className} overlaps ${b.className}`);
            }
          });
          const gap = Math.floor(rect(slot).top - rect(wallet).bottom);
          if (gap < 8) out.push(`word slot ${gap}px below the wallet`);
          return { out, gap };
        });
        least = Math.min(least, seen.gap);
        bad.push(...seen.out.map((m) => `${at}: ${m}`));
        if (R1C_SHOTS && size.width !== 1024 && !['1', '2', '9'].includes(at.split('.')[0]!)) await page.screenshot({ path: `${R1C_SHOTS}/pause-${at}-${size.width}x${size.height}.png`, animations: 'disabled', scale: 'css' });
        await right(page);
        await runUntil(page, async () => (await page.getByTestId('pause').count()) === 0, 100);
      }
    }
    console.log(`${size.width}x${size.height}: least gap ${least}px`);
    expect(renamed).toBe(true);
    expect(heroLines).toEqual(expect.arrayContaining(['4.1 has a bin', '6.3 has a net']));
    expect(bad).toEqual([]);
  });
}

// Offline after the first load needs the service worker of a built app: serve `VITE_DATA_MODE=local npm run build:reading`
// with `vite preview` and give its address in READING_OFFLINE_URL. A built local-mode app shows the problem notice instead of
// the rack, so this asks the service worker for every drawing of the 10 books and every tile picture.
test('serves every drawing and picture offline after one load', async ({ page, context }) => {
  const url = process.env.READING_OFFLINE_URL;
  test.skip(!url, 'READING_OFFLINE_URL is not set');
  const files = ['art', 'pictures'].flatMap((dir) => readdirSync(`reading/public/${dir}`).map((f) => `/${dir}/${f}`));
  expect(files).toHaveLength(66);
  await page.goto(url!);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('problem')).toBeVisible();
  const missing = await page.evaluate(async (list) => {
    const got = await Promise.all(list.map(async (f) => ((await (await fetch(f)).text()).startsWith('<svg') ? null : f)));
    return got.filter(Boolean);
  }, files);
  expect(missing).toEqual([]);
});
