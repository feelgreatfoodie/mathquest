import { expect, test, type Page } from '@playwright/test';
// @ts-expect-error plain .mjs script, no types
import { browserVisit } from '../../scripts/reading-live-probe.mjs';
import { AUTH, FS, OWNER, PROJECT, call, fields, setSignin2 } from './seedSignin2';

/**
 * Reading Quest against the real server: the Auth, Firestore and Functions emulators (project demo-e2e), the real
 * kidSignIn and rules, and Reading's own dev server. `npm run test:e2e:emulator`. SCREENSHOTS=1 also writes the PNGs
 * under docs/screenshots/reading/. Names, ids, the email and the passcodes are made up.
 *
 * Kip has a picture PIN and a digit PIN. Dee has a digit PIN only. The sign-in screen follows Math Quest's rule.
 */
const READING = `http://localhost:${Number(process.env.E2E_READING_PORT) || 5197}/`;
const KIP = { id: 'kidkip000000000000004', name: 'Kip', username: 'kip_reads', pin: '4821', picture: 'cabi' };
const DEE = { id: 'kiddee000000000000005', name: 'Dee', username: 'dee_reads', pin: '2753' };
const LOCKED = 'Too many wrong tries. Ask a grown-up to open Grown-ups and tap Unlock.';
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
  await put(`families/${localId}/kids/${DEE.id}`, { id: DEE.id, name: DEE.name, createdAt: 1, hasPin: true, username: DEE.username, settings: { learner: 'reader' }, game: GAME });
  await call('setKidPin', idToken, { kidId: DEE.id, pin: DEE.pin });
  await put(`usernames/${DEE.username}`, { familyUid: localId, kidId: DEE.id, createdAt: 1 });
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

const typeDigits = async (page: Page, code: string) => {
  for (const d of code) await page.locator('.keypad .key', { hasText: new RegExp(`^${d}$`) }).click();
};

/** Legacy mode: a typed first name, then the digit keypad. */
async function typeName(page: Page, name: string) {
  await page.getByLabel('First name').fill(name);
  await page.getByRole('button', { name: 'Next' }).click();
}
async function signIn(page: Page, kid: { name: string; pin: string } = KIP) {
  await typeName(page, kid.name);
  await typeDigits(page, kid.pin);
}

/** signin2 mode: a username, then the pad passcodeKind names. */
async function typeUsername(page: Page, username: string) {
  await page.getByLabel('Your username').fill(username);
  await page.getByRole('button', { name: 'Next' }).click();
}

/** Records whether a picture grid was ever in the document, however briefly. */
const watchGrid = (page: Page) =>
  page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('.picture-pad')) sessionStorage.setItem('saw-grid', '1');
    }).observe(document, { childList: true, subtree: true });
  });
const sawGrid = (page: Page) => page.evaluate(() => sessionStorage.getItem('saw-grid'));

const storeTile = (page: Page, username: string, kinds: Record<string, string> | null) =>
  page.addInitScript(
    ([tiles, k]) => {
      localStorage.setItem('mathquest:v1:device-tiles', tiles!);
      if (k) localStorage.setItem('reading:v1:tileKinds', k);
    },
    [JSON.stringify([{ username, hero: 'dino', color: 'blue', kind: 'pictures' }]), kinds ? JSON.stringify(kinds) : null],
  );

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
      await typeName(page, KIP.name);
      await expect(page.locator('.keypad')).toBeVisible();
      await expect(page.getByTestId('picture-pad')).toHaveCount(0);
      await fits(page, `pad-${size}`);
      // A wrong PIN stays on the pad with the server's line.
      await typeDigits(page, '0000');
      await expect(page.locator('.pad-panel .error')).toContainText("didn't match", { timeout: 20_000 });
      await fits(page, `pad-wrong-${size}`);
      await typeDigits(page, KIP.pin);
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
      await expect(panel).toContainText('Daily gem limits');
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

test.describe('which pad', () => {
  test.use({ viewport: SIZES.landscape });
  test.beforeEach(async () => {
    await seed();
  });

  test('a digits kid gets the keypad, a wrong PIN shakes, and the lockout line shows after 5 tries', async ({ page }) => {
    await watchGrid(page);
    await page.goto(READING);
    await typeName(page, DEE.name);
    const line = page.locator('.pad-panel .error');
    for (let i = 0; i < 6; i++) {
      const answered = page.waitForResponse((r) => r.url().endsWith('/kidSignIn') && r.request().method() === 'POST');
      await typeDigits(page, '0000');
      await answered;
      await expect(line).toContainText(i < 5 ? "That username and passcode didn't match." : LOCKED);
      await expect(page.locator('.pin-dots.shake')).toHaveAttribute('aria-label', '0 of 4 digits');
    }
    expect(await sawGrid(page)).toBeNull();
  });

  test('a digits kid signs in, and their tile opens the keypad on the next open', async ({ page }) => {
    await watchGrid(page);
    const bodies: Record<string, unknown>[] = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/kidSignIn') && r.method() === 'POST') bodies.push((JSON.parse(r.postData()!) as { data: Record<string, unknown> }).data);
    });
    await page.goto(READING);
    await signIn(page, DEE);
    await expect(page.getByTestId('locked')).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await page.getByTestId('tile').click();
    await typeDigits(page, DEE.pin);
    await expect(page.getByTestId('locked')).toBeVisible({ timeout: 20_000 });
    expect(bodies).toHaveLength(2);
    for (const b of bodies) expect(b).not.toHaveProperty('username');
    expect(await sawGrid(page)).toBeNull();
  });

  test('a tile from the first Reading build (kind pictures) opens the keypad and signs the digits kid in', async ({ page }) => {
    await watchGrid(page);
    await storeTile(page, DEE.username, null);
    await page.goto(READING);
    await page.getByTestId('tile').click();
    await typeDigits(page, DEE.pin);
    await expect(page.getByTestId('locked')).toBeVisible({ timeout: 20_000 });
    expect(await sawGrid(page)).toBeNull();
  });

  test('a remembered pictures player gets the grid', async ({ page }) => {
    await storeTile(page, KIP.username, { [KIP.username]: 'pictures' });
    await page.goto(READING);
    await page.getByTestId('tile').click();
    await tapPictures(page, KIP.picture);
    await expect(page.getByTestId('locked')).toBeVisible({ timeout: 20_000 });
  });

  test('signin2: passcodeKind gives a picture player the grid', async ({ page }) => {
    await setSignin2(true);
    await page.goto(READING);
    await typeUsername(page, KIP.username);
    await tapPictures(page, KIP.picture);
    await expect(page.getByTestId('locked')).toBeVisible({ timeout: 20_000 });
  });

  test('signin2: a digits kid with a username gets the keypad, typed and from a tile', async ({ page }) => {
    await setSignin2(true);
    await watchGrid(page);
    await page.goto(READING);
    await typeUsername(page, DEE.username);
    await typeDigits(page, DEE.pin);
    await expect(page.getByTestId('locked')).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await page.getByTestId('tile').click();
    await typeDigits(page, DEE.pin);
    await expect(page.getByTestId('locked')).toBeVisible({ timeout: 20_000 });
    expect(await sawGrid(page)).toBeNull();
  });
});

// The live probe's browser steps, against the emulator, so a renamed label or test id shows here and not at deploy.
test('reading-live-probe’s visit reads locked, then the rack and its gems', async ({ browser }) => {
  const fam = await seed();
  const visit = browserVisit(browser, READING);
  expect(await visit({ name: DEE.name, pin: DEE.pin })).toEqual({ screen: 'locked' });
  const kip = { name: KIP.username, picture: KIP.picture };
  expect(await visit(kip)).toEqual({ screen: 'locked' });
  await turnOn(fam);
  expect(await visit(kip)).toEqual({ screen: 'rack', gems: '42' });
});
