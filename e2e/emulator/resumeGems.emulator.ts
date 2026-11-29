import { expect, test } from '@playwright/test';
import { FS, OWNER, PIP, seedFamily, setSignin2 } from './seedSignin2';

/**
 * Math Quest reads the kid again on return to front (plan D1): gems added from outside the tab show without a reload. Runs
 * against the Auth, Firestore and Functions emulators (`npm run test:e2e:emulator`). Made-up names and ids.
 */
test('Home shows gems added elsewhere after hidden then visible, with no reload', async ({ page }) => {
  const fam = await seedFamily();
  await setSignin2(true);
  const setGems = async (gems: number) => {
    const res = await fetch(`${FS}/families/${fam}/kids/${PIP.id}?updateMask.fieldPaths=game.gems`, {
      method: 'PATCH',
      headers: OWNER,
      body: JSON.stringify({ fields: { game: { mapValue: { fields: { gems: { integerValue: String(gems) } } } } } }),
    });
    if (!res.ok) throw new Error(`gems ${res.status} ${await res.text()}`);
  };
  await setGems(42);

  await page.goto('/');
  await page.getByTestId('door-player').click();
  await page.getByPlaceholder('username').fill(PIP.username);
  await page.getByTestId('username-next').click();
  for (const d of PIP.pin) await page.locator('.keypad .key', { hasText: new RegExp(`^${d}$`) }).first().click();
  const gems = page.locator('.stat', { hasText: 'gems' }).first();
  await expect(gems).toContainText('42', { timeout: 20_000 });
  await page.evaluate(() => (window as unknown as { stayed: boolean }).stayed = true);

  await setGems(44);
  const show = (state: string) =>
    page.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await show('hidden');
  await expect(gems).toContainText('42');
  await show('visible');
  await expect(gems).toContainText('44', { timeout: 15_000 });
  expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed)).toBe(true);
});
