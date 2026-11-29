import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { FS, MAYA, OWNER, PROJECT, fields, seedFamily, setSignin2 } from './seedSignin2';

/**
 * The Reading switch and daily caps in Math Quest Grown-ups (plan D11), and the switch reaching Reading Quest. Runs against
 * the Auth, Firestore and Functions emulators (`npm run test:e2e:emulator`). Names, ids, the email and the PIN are made up.
 */
const READING = `http://localhost:${Number(process.env.E2E_READING_PORT) || 5197}/`;
const GROWN_PIN = '7391';

const read = async (path: string) => (await (await fetch(`${FS}/${path}`, { headers: OWNER })).json()) as { fields?: Record<string, { booleanValue?: boolean; integerValue?: string }> };

test('a grown-up turns Reading on and sets the caps, and the player’s Reading then shows the rack', async ({ page, browser }) => {
  const fam = await seedFamily();
  // The seeded parent's Grown-up PIN, in the old on-doc form the first right PIN moves to the server.
  await fetch(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/parentPins/${fam}`, { method: 'DELETE', headers: OWNER });
  await fetch(`${FS}/families/${fam}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: fields({ pinHash: createHash('sha256').update(`mathquest:${fam}:${GROWN_PIN}`).digest('hex'), createdAt: 1 }) }) });
  const maya = `families/${fam}/kids/${MAYA.id}`;

  // The player's Reading first: locked, with no access doc.
  const kidContext = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  const reading = await kidContext.newPage();
  // The narrator ends at once.
  await reading.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak: (u: { onend?: () => void }) => setTimeout(() => u.onend?.(), 0), cancel() {}, getVoices: () => [], addEventListener() {}, removeEventListener() {} } });
  });
  // Reading signs in by username (signin2 on). Math Quest's grown-up door below is the legacy title (signin2 off). Each
  // part sets its own mode, so no earlier spec decides it.
  const openReading = async () => {
    await setSignin2(true);
    await reading.goto(READING);
    await reading.getByLabel('Your username').or(reading.getByTestId('tile')).first().waitFor({ timeout: 20_000 });
    if (await reading.getByTestId('tile').count()) await reading.getByTestId('tile').click();
    else {
      await reading.getByLabel('Your username').fill(MAYA.username);
      await reading.getByRole('button', { name: 'Next' }).click();
    }
    for (const l of MAYA.picture) await reading.locator(`.picture-key[data-icon="${l.charCodeAt(0) - 97}"]`).click();
  };
  await openReading();
  await expect(reading.getByTestId('locked')).toBeVisible({ timeout: 20_000 });

  // The grown-up signs in as the seeded account, through the Auth emulator's popup.
  await setSignin2(false);
  await page.goto('/');
  await page.getByTestId('title-grownups').click();
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: /sign in with google/i }).click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');
  await popup.getByText('parent-door@example.com').click({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Who is playing?' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Grown-ups area' }).click();
  for (const d of GROWN_PIN) await page.locator('.keypad .key', { hasText: new RegExp(`^${d}$`) }).first().click();
  await page.getByRole('button', { name: MAYA.name, exact: true }).click({ timeout: 15_000 });

  const on = page.getByTestId('reading-on');
  await expect(on).not.toBeChecked({ timeout: 15_000 });
  expect((await read(`${maya}/reading/access`)).fields).toBeUndefined();
  await on.click();
  await expect(on).toBeChecked({ timeout: 10_000 });
  expect((await read(`${maya}/reading/access`)).fields?.on).toEqual({ booleanValue: true });

  await page.getByTestId('reading-full').fill('10');
  await page.getByTestId('reading-half').fill('20');
  await page.getByTestId('reading-save-caps').click();
  await expect(page.getByTestId('reading-panel').getByRole('status')).toBeVisible({ timeout: 10_000 });
  expect((await read(`${maya}/reading/settings`)).fields).toMatchObject({ fullRate: { integerValue: '10' }, halfRate: { integerValue: '20' } });

  await openReading();
  await expect(reading.getByTestId('rack')).toBeVisible({ timeout: 20_000 });

  // With 20 earned today the caps of 10 and 20 are used up: a first try, 1 gem below them, pays 0.
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const seeded = await fetch(`${FS}/${maya}/reading/state`, {
    method: 'PATCH',
    headers: OWNER,
    body: JSON.stringify({ fields: { readingGemsToday: { mapValue: { fields: { date: { stringValue: today }, earned: { integerValue: '20' } } } }, reads: { mapValue: { fields: {} } }, recentAwardIds: { arrayValue: {} }, updatedAt: { timestampValue: now.toISOString() } } }),
  });
  expect(seeded.ok).toBe(true);
  const gems = async () => Number(((await read(maya)).fields as any).game.mapValue.fields.gems.integerValue);
  const before = await gems();
  await reading.getByTestId('book-01-rex-can-hop').click();
  await reading.getByRole('button', { name: 'Read!' }).click();
  await expect(reading.getByTestId('pause')).toBeVisible({ timeout: 30_000 });
  const word = (await reading.getByTestId('word-slot').innerText()).replace(/\s/g, '').toLowerCase();
  await reading.locator(`[data-testid="choice"][data-word="${word}"]`).click();
  const state = async () => (await read(`${maya}/reading/state`)).fields as any;
  // The award is recorded when it is paid, even when it pays nothing.
  await expect.poll(async () => (await state()).recentAwardIds.arrayValue.values?.length ?? 0, { timeout: 15_000 }).toBe(1);
  expect((await state()).readingGemsToday.mapValue.fields.earned.integerValue).toBe('20');
  expect(await gems()).toBe(before);
  await kidContext.close();
});
