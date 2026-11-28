import { expect, test, type Page } from '@playwright/test';
// @ts-expect-error plain .mjs script, no types
import { browserVisit } from '../../scripts/reading-live-probe.mjs';
import { AUTH, FS, OWNER, PROJECT, call, fields } from './seedSignin2';

/**
 * Reading Quest against the real server: the Auth, Firestore and Functions emulators (project demo-e2e), the real
 * kidSignIn and rules, and Reading's own dev server. `npm run test:e2e:emulator`. SCREENSHOTS=1 also writes the PNGs
 * under docs/screenshots/reading/. Names, ids, the email and the passcodes are made up.
 */
const READING = `http://localhost:${Number(process.env.E2E_READING_PORT) || 5197}/`;
const KIP = { id: 'kidkip000000000000004', name: 'Kip', username: 'kip_reads', pin: '4821', picture: 'cabi' };
const GAME = { xp: 300, gems: 42, streakDays: 1, lastPlayedDay: null, bestCombo: 2, heroes: ['knight', 'dino'], hero: 'dino' };
const SIZES = { portrait: { width: 820, height: 1180 }, landscape: { width: 1180, height: 820 } };

async function put(path: string, data: object) {
  const res = await fetch(`${FS}/${path}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: fields(data) }) });
  if (!res.ok) throw new Error(`seed ${path} ${res.status} ${await res.text()}`);
}

async function seed(): Promise<string> {
  await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  const idp = JSON.stringify({ sub: 'parent-reading-sub', email: 'parent-reading@example.com', email_verified: true });
  const res = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=fake`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postBody: `id_token=${encodeURIComponent(idp)}&providerId=google.com`, requestUri: 'http://localhost', returnSecureToken: true, returnIdpCredential: true }),
  });
  const { idToken, localId } = (await res.json()) as { idToken: string; localId: string };
  await call('registerParent', idToken, {});
  await put(`families/${localId}`, { createdAt: 1 });
  await put(`parentPins/${localId}`, { verifiedAt: Date.now() });
  await put(`families/${localId}/kids/${KIP.id}`, { id: KIP.id, name: KIP.name, createdAt: 1, hasPin: true, username: KIP.username, settings: { learner: 'prereader' }, game: GAME });
  await call('setKidPin', idToken, { kidId: KIP.id, pin: KIP.pin });
  await call('setKidPicturePin', idToken, { kidId: KIP.id, picture: KIP.picture });
  await put(`usernames/${KIP.username}`, { familyUid: localId, kidId: KIP.id, createdAt: 1 });
  return localId;
}

/** The kid doc as stored, with its updateTime: any write at all changes it. */
const kidDoc = async (fam: string) => (await fetch(`${FS}/families/${fam}/kids/${KIP.id}`, { headers: OWNER })).text();

const turnOn = (fam: string) =>
  fetch(`${FS}/families/${fam}/kids/${KIP.id}/reading/access`, {
    method: 'PATCH',
    headers: OWNER,
    body: JSON.stringify({ fields: { on: { booleanValue: true }, at: { timestampValue: new Date().toISOString() } } }),
  });

const tapPictures = async (page: Page, letters: string) => {
  for (const l of letters) await page.locator(`.picture-key[data-icon="${l.charCodeAt(0) - 97}"]`).click();
};

async function signIn(page: Page) {
  await page.getByLabel('Your username').fill(KIP.username);
  await page.getByRole('button', { name: 'Next' }).click();
  await tapPictures(page, KIP.picture);
}

/** The document does not scroll, and every control and slot is wholly on screen. */
async function fits(page: Page, shot: string) {
  await page.evaluate(() => document.fonts.ready);
  const bad = await page.evaluate(() => {
    const d = document.documentElement;
    const out: string[] = [];
    if (d.scrollHeight > innerHeight) out.push(`scrollHeight ${d.scrollHeight} > ${innerHeight}`);
    if (d.scrollWidth > innerWidth) out.push(`scrollWidth ${d.scrollWidth} > ${innerWidth}`);
    for (const el of document.querySelectorAll('h1, button, input, svg, li, .panel')) {
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) out.push(`${el.tagName}.${el.getAttribute('class')} off screen: ${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)}`);
    }
    return out;
  });
  expect(bad, shot).toEqual([]);
  if (process.env.SCREENSHOTS) await page.screenshot({ path: `docs/screenshots/reading/${shot}.png`, animations: 'disabled' });
}

for (const [orientation, viewport] of Object.entries(SIZES)) {
  const size = `${viewport.width}x${viewport.height}`;

  test.describe(`Reading at ${size} (${orientation})`, () => {
    test.use({ viewport });
    let fam: string;
    test.beforeEach(async () => {
      fam = await seed();
    });

    test('PIN sign-in shows the locked screen without access, and writes nothing to the kid doc', async ({ page }) => {
      const before = await kidDoc(fam);
      await page.goto(READING);
      await expect(page.getByTestId('signin')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(KIP.name, { exact: true })).toHaveCount(0);
      await fits(page, `signin-${size}`);
      await page.getByLabel('Your username').fill(KIP.username);
      await page.getByRole('button', { name: 'Next' }).click();
      await expect(page.getByTestId('picture-pad')).toBeVisible();
      await fits(page, `pad-${size}`);
      // A wrong PIN stays on the pad with the server's line.
      await tapPictures(page, 'aaaa');
      await expect(page.getByRole('alert')).toContainText("didn't match", { timeout: 20_000 });
      await fits(page, `pad-wrong-${size}`);
      await tapPictures(page, KIP.picture);
      await expect(page.getByTestId('locked')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('heading', { name: 'Ask a grown-up to turn on Reading' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Read this to me' })).toBeVisible();
      await expect(page.getByTestId('rack')).toHaveCount(0);
      await fits(page, `locked-${size}`);
      expect(await kidDoc(fam)).toBe(before);
    });

    test('with access on: the rack, the shared wallet, the grown-up hold, and a tile after reload', async ({ page }) => {
      await turnOn(fam);
      const before = await kidDoc(fam);
      await page.goto(READING);
      await signIn(page);
      await expect(page.getByTestId('rack')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId('gems')).toHaveText('42');
      await expect(page.getByTestId('hero')).toHaveAttribute('data-hero', 'dino');
      await expect(page.getByText(`Max + ${KIP.name}`)).toBeVisible();
      await expect(page.getByTestId('slot')).toHaveCount(10);
      await fits(page, `rack-${size}`);

      const lock = page.getByRole('button', { name: 'Grown-ups: hold for 2 seconds' });
      const panel = page.getByTestId('grownups-panel');
      // A tap and a 1 s hold open nothing.
      await lock.click();
      await lock.hover();
      await page.mouse.down();
      await page.waitForTimeout(1_000);
      await page.mouse.up();
      await page.waitForTimeout(1_300);
      await expect(panel).toHaveCount(0);
      await page.mouse.down();
      await expect(panel).toBeVisible({ timeout: 4_000 });
      await page.mouse.up();
      await expect(panel).toContainText('Coming soon');
      await fits(page, `grownups-${size}`);
      await panel.getByRole('button', { name: 'Close' }).click();
      await expect(panel).toHaveCount(0);

      // The PIN is required on every open: a reload shows sign-in again, now with the remembered hero tile and no name.
      await page.reload();
      await expect(page.getByTestId('tile')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId('rack')).toHaveCount(0);
      await expect(page.getByText(KIP.name, { exact: true })).toHaveCount(0);
      await fits(page, `signin-tile-${size}`);
      await page.getByTestId('tile').click();
      await tapPictures(page, KIP.picture);
      await expect(page.getByTestId('rack')).toBeVisible({ timeout: 20_000 });
      expect(await kidDoc(fam)).toBe(before);
    });

    test('a config/reading minVersion above this build shows the update notice', async ({ page }) => {
      await turnOn(fam);
      await put('config/reading', { minVersion: 9_999_999_999 });
      await page.goto(READING);
      await signIn(page);
      await expect(page.getByTestId('update')).toBeVisible({ timeout: 20_000 });
      await fits(page, `update-${size}`);
    });
  });
}

// The live probe's browser steps, against the emulator, so a renamed label or test id shows here and not at deploy.
test('reading-live-probe’s visit reads locked, then the rack and its gems', async ({ browser }) => {
  const fam = await seed();
  const visit = browserVisit(browser, READING);
  const kip = { name: KIP.username, picture: KIP.picture };
  expect(await visit(kip)).toEqual({ screen: 'locked' });
  await turnOn(fam);
  expect(await visit(kip)).toEqual({ screen: 'rack', gems: '42' });
});
