import { expect, test, type Page } from '@playwright/test';
import { FS, MAYA, OWNER, seedFamily, setSignin2 } from './seedSignin2';

/**
 * Leaving a book against the real rules and award docs: the same word pays once, and gems that waited through an offline
 * leave are paid once. A leave writes nothing to Firestore. Made-up names and ids.
 */
const READING = `http://localhost:${Number(process.env.E2E_READING_PORT) || 5197}/`;

const get = async (path: string) => (await fetch(`${FS}/${path}`, { headers: OWNER })).text();
const doc = async (path: string) => JSON.parse(await get(path)) as { fields?: any; updateTime?: string };

async function openBook(page: Page) {
  await page.getByTestId('book-01-rex-can-hop').click();
  await page.getByRole('button', { name: 'Read!' }).click();
}

async function signedIn(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak: (u: { onend?: () => void }) => setTimeout(() => u.onend?.(), 0), cancel() {}, getVoices: () => [], addEventListener() {}, removeEventListener() {} } });
  });
  const fam = await seedFamily();
  await setSignin2(true);
  const kid = `families/${fam}/kids/${MAYA.id}`;
  await fetch(`${FS}/${kid}/reading/access`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { on: { booleanValue: true }, at: { timestampValue: new Date().toISOString() } } }) });
  const gems = async () => Number((await doc(kid)).fields.game.mapValue.fields.gems.integerValue);
  const before = await gems();
  await page.goto(READING);
  await page.getByLabel('Your username').fill(MAYA.username);
  await page.getByRole('button', { name: 'Next' }).click();
  for (const l of MAYA.picture) await page.locator(`.picture-key[data-icon="${l.charCodeAt(0) - 97}"]`).click();
  await expect(page.getByTestId('gems')).toHaveText(String(before), { timeout: 20_000 });
  const awards = async () => ((await doc(`${kid}/reading/state`)).fields?.recentAwardIds.arrayValue.values ?? []).length;
  /** Opens the book and answers its first pause. */
  const answer = async () => {
    await expect(page.getByTestId('pause')).toBeVisible({ timeout: 30_000 });
    const word = (await page.getByTestId('word-slot').innerText()).replace(/\s/g, '').toLowerCase();
    await page.locator(`[data-testid="choice"][data-word="${word}"]`).click();
    return word;
  };
  const leave = async () => {
    await page.getByRole('button', { name: 'Hold to go to the rack' }).hover();
    await page.mouse.down();
    await expect(page.getByTestId('rack')).toBeVisible({ timeout: 4000 });
    await page.mouse.up();
  };
  return { kid, gems, before, awards, answer, leave };
}

test('leave and reopen: the word pays once, and a leave writes nothing', async ({ page }) => {
  const r = await signedIn(page);
  await openBook(page);
  const word = await r.answer();
  await r.leave();
  await expect.poll(r.gems, { timeout: 15_000 }).toBe(r.before + 1);
  await expect.poll(r.awards).toBe(1);
  const stored = async () => [await get(r.kid), await get(`${r.kid}/reading/state`)];
  const was = await stored();

  // Reopened and left again with nothing answered: neither doc is written, so each keeps its updateTime.
  await openBook(page);
  await expect(page.getByTestId('page')).toBeVisible();
  await r.leave();
  await page.waitForTimeout(2000);
  expect(await stored()).toEqual(was);

  // Read to the end: no second pause for the word, and 1 chest.
  await openBook(page);
  await expect(page.getByTestId('end')).toBeVisible({ timeout: 60_000 });
  await expect.poll(r.awards, { timeout: 15_000 }).toBe(2);
  const chest = (await r.gems()) - r.before - 1;
  expect(chest).toBeGreaterThanOrEqual(1);
  expect(chest).toBeLessThanOrEqual(3);
  expect((await doc(`${r.kid}/readingCards/w-${word}`)).fields.stats.mapValue.fields.pauses.integerValue).toBe('1');
});

test('an offline leave: the waiting gem is paid later, once', async ({ page, context }) => {
  const r = await signedIn(page);
  await openBook(page);
  await expect(page.getByTestId('pause')).toBeVisible({ timeout: 30_000 });
  await context.setOffline(true);
  await r.answer();
  await r.leave();
  await expect(page.getByTestId('waiting')).toContainText('waiting', { timeout: 20_000 });
  expect(await r.gems()).toBe(r.before);

  await context.setOffline(false);
  await expect.poll(r.gems, { timeout: 30_000 }).toBe(r.before + 1);
  await expect(page.getByTestId('waiting')).toHaveCount(0, { timeout: 15_000 });
  // Another return of the connection pays nothing again.
  await context.setOffline(true);
  await context.setOffline(false);
  await openBook(page);
  await page.waitForTimeout(3000);
  expect([await r.gems(), await r.awards()]).toEqual([r.before + 1, 1]);
});
