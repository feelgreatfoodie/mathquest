import { readFileSync, mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Reading Quest, Read With Me, in local mode: no Firebase, the made-up player Pip, gems on the device. The voice is a stub
 * that reports a boundary and the end at once. R1B2_SHOTS=<dir> writes the screenshots there.
 */
const READING = `http://localhost:${Number(process.env.E2E_READING_LOCAL_PORT) || 5196}/`;
const KID = 'local-kid';
const BOOK = '01-rex-can-hop';
const SHOTS = process.env.R1B2_SHOTS ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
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
const stored = (page: Page, name: string) => page.evaluate((k) => Number(localStorage.getItem(k) ?? 0), `reading:v1:${KID}:${name}`);
/** Answers every pause until the end screen. */
async function readThrough(page: Page) {
  for (;;) {
    await expect(page.getByTestId('pause').or(page.getByTestId('end'))).toBeVisible({ timeout: 30_000 });
    if (await page.getByTestId('end').isVisible()) return;
    await right(page);
    await expect(page.getByTestId('pause')).toHaveCount(0, { timeout: 10_000 });
  }
}

test('rack, book, pause, first try pays 2, the chest, and the rack shows it saved', async ({ page }) => {
  await open(page, runAt(0));
  await expect(page.getByTestId('rack')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('slot')).toHaveCount(10);
  await expect(page.locator('.has-book')).toHaveCount(3);
  await expect(gems(page)).toHaveText('0');
  await startBook(page);
  await toPause(page);
  await right(page);
  await expect.poll(() => stored(page, 'gems')).toBe(2);
  await readThrough(page);
  await expect(page.getByTestId('word-strip')).toContainText('I read it!');
  const total = await stored(page, 'gems');
  await expect(page.getByTestId('end-gems')).toHaveText(`+${total}`, { timeout: 10_000 });
  await page.getByRole('button', { name: 'Rack' }).click();
  await expect(gems(page)).toHaveText(String(total));
  await expect(page.getByTestId('saved')).toHaveText('Saved! ×1');
});

test('"Try again" and then the right picture pays 1', async ({ page }) => {
  await open(page, runAt(1));
  await startBook(page);
  await toPause(page);
  await wrong(page);
  await expect(page.getByRole('status')).toHaveText('Try again!');
  await right(page);
  await expect.poll(() => stored(page, 'gems')).toBe(1);
});

test('with no letter clips, help lights each letter, says the word, and a tap then pays 1', async ({ page }) => {
  await page.clock.install();
  await open(page, runAt(1));
  await startBook(page);
  // Small steps: the pause has been open under 100 ms when the loop stops.
  for (let i = 0; i < 200 && !(await page.getByTestId('pause').count()); i++) await page.clock.runFor(100);
  await expect(page.getByTestId('pause')).toHaveAttribute('data-phase', 'ask');
  // Step 1 waits 2 s.
  await page.clock.runFor(1500);
  await expect(page.getByTestId('pause')).toHaveAttribute('data-phase', 'ask');
  await page.clock.runFor(600);
  await expect(page.getByTestId('pause')).toHaveAttribute('data-phase', 'help');
  await expect(page.locator('.choice.glow')).toHaveCount(1);
  const target = await word(page);
  const seen: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.clock.runFor(150);
    const lit = await page.locator('.word-slot .lit').allInnerTexts();
    if (lit[0] && seen.at(-1) !== lit[0]) seen.push(lit[0]);
  }
  expect(seen.join('')).toBe(target);
  expect(await page.evaluate(() => (window as unknown as { __said: string[] }).__said)).toContain(`This says ${target}.`);
  await right(page);
  await page.clock.runFor(2000);
  await expect.poll(() => stored(page, 'gems')).toBe(1);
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

test('offline, a pause shows "+2 waiting" on the stored total; back online it is paid', async ({ page, context }) => {
  await open(page, { ...runAt(1), [`reading:v1:${KID}:gems`]: '10' });
  await startBook(page);
  await toPause(page);
  await context.setOffline(true);
  await right(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('reading:v1:pendingAwards'))).toContain('"base":2');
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
      for (let i = 0; i < 80 && !(await until()); i++) await page.clock.runFor(250);
    };
    await open(page, { ...runAt(1), [`reading:v1:${KID}:gems`]: '42' });
    await expect(page.getByTestId('rack')).toBeVisible({ timeout: 20_000 });
    await fits(page, 'rack', size);

    const lock = page.getByRole('button', { name: 'Grown-ups: hold for 2 seconds' });
    await lock.hover();
    await page.mouse.down();
    await page.clock.runFor(2100);
    await page.mouse.up();
    await expect(page.getByTestId('caps')).toContainText('Full to 60, half to 100');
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
    await expect(page.getByRole('status')).toHaveText('Try again!');
    await fits(page, 'try-again', size);
    await wrong(page, 1);
    await expect(page.getByTestId('pause')).toHaveAttribute('data-phase', 'help');
    await fits(page, 'help-glow', size);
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
  await page.setContent(`<meta charset="utf-8"><style>body{margin:20px;display:grid;grid-template-columns:repeat(5,1fr);gap:14px;font-family:system-ui}div{border:3px solid #111;display:flex;flex-direction:column;align-items:center;padding:8px}span{font-size:84px}b{font-size:30px}</style>${cells}`);
  await expect(page.locator('div')).toHaveCount(Object.keys(list).length);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pictures.png` });
  await context.close();
});

test('the end strip lists only words the child tapped (S3)', async ({ page }) => {
  await page.clock.install();
  await open(page, runAt(1));
  await startBook(page);
  const run = async (until: () => Promise<boolean>) => {
    for (let i = 0; i < 100 && !(await until()); i++) await page.clock.runFor(250);
  };
  await run(async () => (await page.getByTestId('pause').count()) > 0);
  // No tap: the narrator taps it.
  const skipped = await word(page);
  await run(async () => (await page.getByTestId('pause').count()) === 0);
  const tapped: string[] = [];
  for (;;) {
    await run(async () => (await page.locator('[data-testid="pause"][data-phase="ask"], [data-testid="end"]').count()) > 0);
    if (await page.getByTestId('end').count()) break;
    tapped.push(await word(page));
    await right(page);
    await run(async () => (await page.getByTestId('pause').count()) === 0);
  }
  expect(tapped).not.toContain(skipped);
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
  await expect(page.locator('.fly')).toHaveCount(2);
  if (SHOTS) {
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${SHOTS}/pause-right-1024x768.png` });
  }
  await expect(gems(page)).toHaveText('12');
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
  await open(page, runAt(1));
  await startBook(page);
  await toPause(page);
  const look = (tile: Locator) => tile.evaluate((el) => ({ animation: getComputedStyle(el).animationName, shadow: getComputedStyle(el).boxShadow }));
  await wrong(page);
  await expect(page.locator('.choice.wiggle')).toHaveCount(1);
  expect.soft((await look(page.locator('.choice.wiggle'))).animation, 'wrong tile').toBe('none');
  await wrong(page, 1);
  await expect(page.locator('.choice.glow')).toHaveCount(1);
  const target = await look(page.locator(`[data-testid="choice"][data-word="${await word(page)}"]`));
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
