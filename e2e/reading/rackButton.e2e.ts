import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { button, holdTests, open, press, startBook } from './rackHarness';

/** The Rack button in Chrome. RACK_SHOTS=<dir> writes the screenshots there. */
const SHOTS = process.env.RACK_SHOTS ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const SIZES = [{ width: 1180, height: 820 }, { width: 1024, height: 768 }, { width: 820, height: 1180 }, { width: 768, height: 1024 }];

holdTests();

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** No scroll, and neither the button nor its bubble meets a control. */
async function clear(page: Page, name: string, controls: string[]) {
  await page.evaluate(() => document.fonts.ready);
  const size = page.viewportSize()!;
  const scroll = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]);
  expect(scroll, `${name} scroll`).toEqual([0, 0]);
  const boxes: [string, Box][] = [];
  for (const sel of controls) {
    const all = page.locator(sel);
    expect(await all.count(), `${name}: ${sel}`).toBeGreaterThan(0);
    for (let i = 0; i < (await all.count()); i++) boxes.push([`${sel} ${i}`, (await all.nth(i).boundingBox())!]);
  }
  const mine = (await button(page).boundingBox())!;
  expect([mine.width, mine.height], `${name} size`).toEqual([56, 56]);
  for (const [sel, b] of boxes) expect(overlaps(mine, b), `${name}: button over ${sel}`).toBe(false);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${size.width}x${size.height}.png`, animations: 'disabled' });
  // The bubble of a short touch.
  await press(page);
  await page.mouse.up();
  const hint = page.locator('.hold-hint');
  await expect(hint).toBeVisible();
  const bubble = (await hint.boundingBox())!;
  expect(bubble.x >= 0 && bubble.y >= 0 && bubble.x + bubble.width <= size.width && bubble.y + bubble.height <= size.height, `${name} bubble on screen`).toBe(true);
  for (const [sel, b] of boxes) expect(overlaps(bubble, b), `${name}: bubble over ${sel}`).toBe(false);
  expect(await hint.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-bubble-${size.width}x${size.height}.png`, animations: 'disabled' });
  // The clock is held: the bubble goes after 2.6 s of it, before the next measure.
  await page.clock.runFor(3000);
  await expect(hint).toHaveCount(0);
}

for (const size of SIZES) {
  test(`the button is clear of every control, with no scroll, at ${size.width}x${size.height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    await page.clock.install({ time: 0 });
    await open(page);
    await expect(page.getByTestId('rack')).toBeVisible({ timeout: 20_000 });
    await page.clock.pauseAt(60_000);
    await startBook(page);
    await clear(page, 'page', ['[aria-label^="Read the page again"]', '[aria-label="Next page"]', '.mute']);
    const next = page.getByRole('button', { name: 'Next page' });
    for (let i = 0; i < 400 && !(await page.getByTestId('pause').count()); i++) {
      if (await next.count() && (await next.isEnabled())) await next.click();
      else await page.clock.runFor(50);
    }
    // The pause has 3 tiles: the word and its 2 distractors.
    await expect(page.getByTestId('choice')).toHaveCount(3);
    const pause = ['[data-testid="choice"]', '[data-testid="gems"]', '.mute', '.hint-slot'];
    await clear(page, 'pause', pause);
    await page.clock.runFor(31_000);
    await expect(page.getByRole('button', { name: 'Hint' })).toBeVisible();
    await clear(page, 'pause-hint', [...pause, '.hint']);
  });
}
