import { expect, test, type Page } from '@playwright/test';
import { FS, MAYA, OWNER, seedFamily, setSignin2 } from './seedSignin2';

/**
 * Read With Me against the real rules: a first-try pause raises the kid doc's gems by 1, Math Quest shows the new total, and
 * reading/access turned off locks Reading. `npm run test:e2e:emulator`. Made-up names and ids.
 */
const READING = `http://localhost:${Number(process.env.E2E_READING_PORT) || 5197}/`;

const patch = (path: string, fields: object, mask = '') => fetch(`${FS}/${path}${mask}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
const read = async (path: string) => (await (await fetch(`${FS}/${path}`, { headers: OWNER })).json()) as { fields?: any };
const access = (fam: string, on: boolean) => patch(`families/${fam}/kids/${MAYA.id}/reading/access`, { on: { booleanValue: on }, at: { timestampValue: new Date().toISOString() } });
const pictures = async (page: Page) => {
  for (const l of MAYA.picture) await page.locator(`.picture-key[data-icon="${l.charCodeAt(0) - 97}"]`).click();
};

test('a pause pays into the shared wallet, Math Quest shows it, and access off locks Reading', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak: (u: { onend?: () => void }) => setTimeout(() => u.onend?.(), 0), cancel() {}, getVoices: () => [], addEventListener() {}, removeEventListener() {} } });
  });
  const fam = await seedFamily();
  await setSignin2(true);
  const kid = `families/${fam}/kids/${MAYA.id}`;
  const gems = async () => Number((await read(kid)).fields.game.mapValue.fields.gems.integerValue);
  const before = await gems();
  await access(fam, true);

  await page.goto(READING);
  await page.getByLabel('Your username').fill(MAYA.username);
  await page.getByRole('button', { name: 'Next' }).click();
  await pictures(page);
  await expect(page.getByTestId('gems')).toHaveText(String(before), { timeout: 20_000 });
  await page.getByTestId('book-01-rex-can-hop').click();
  await page.getByRole('button', { name: 'Read!' }).click();
  await expect(page.getByTestId('pause')).toBeVisible({ timeout: 30_000 });
  const word = (await page.getByTestId('word-slot').innerText()).replace(/\s/g, '').toLowerCase();
  await page.locator(`[data-testid="choice"][data-word="${word}"]`).click();
  await expect.poll(gems, { timeout: 15_000 }).toBe(before + 1);
  expect((await read(`${kid}/reading/state`)).fields.readingGemsToday.mapValue.fields.earned).toEqual({ integerValue: '1' });
  await expect.poll(async () => (await read(`${kid}/readingCards/w-${word}`)).fields?.stats.mapValue.fields.firstTry.integerValue).toBe('1');

  // Off, then back to the front: locked, with the book closed.
  await access(fam, false);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByTestId('locked')).toBeVisible({ timeout: 15_000 });

  const math = await page.context().newPage();
  await math.goto('/');
  await math.getByTestId('door-player').click();
  await math.getByPlaceholder('username').fill(MAYA.username);
  await math.getByTestId('username-next').click();
  await pictures(math);
  await expect(math.locator('body')).toContainText(String(before + 1), { timeout: 20_000 });
});

test('a {HERO} book shows the player’s name, pays its pauses and counts the read', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak: (u: { onend?: () => void }) => setTimeout(() => u.onend?.(), 0), cancel() {}, getVoices: () => [], addEventListener() {}, removeEventListener() {} } });
  });
  const fam = await seedFamily();
  await setSignin2(true);
  const kid = `families/${fam}/kids/${MAYA.id}`;
  const gems = async () => Number((await read(kid)).fields.game.mapValue.fields.gems.integerValue);
  const before = await gems();
  const name = (await read(kid)).fields.name.stringValue as string;
  await access(fam, true);

  await page.goto(READING);
  await page.getByLabel('Your username').fill(MAYA.username);
  await page.getByRole('button', { name: 'Next' }).click();
  await pictures(page);
  await page.getByTestId('book-04-the-big-red-bus').click({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Read!' }).click();
  await expect(page.locator('.story')).toContainText(`${name} has a`);
  let answered = 0;
  for (;;) {
    await expect(page.getByTestId('pause').or(page.getByTestId('end'))).toBeVisible({ timeout: 30_000 });
    if (await page.getByTestId('end').isVisible()) break;
    const word = (await page.getByTestId('word-slot').innerText()).replace(/\s/g, '').toLowerCase();
    await page.locator(`[data-testid="choice"][data-word="${word}"]`).click();
    answered++;
    await expect(page.getByTestId('pause')).toHaveCount(0, { timeout: 10_000 });
  }
  expect(answered).toBeGreaterThan(0);
  // 1 gem a first try, then a chest of 1 to 3.
  await expect.poll(async () => (await gems()) - before - answered, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
  expect((await gems()) - before - answered).toBeLessThanOrEqual(3);
  await expect.poll(async () => (await read(`${kid}/reading/state`)).fields?.reads.mapValue.fields['04-the-big-red-bus']?.integerValue).toBe('1');
});
