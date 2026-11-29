// Live acceptance probe for Reading Quest: the app reads the wallet and never writes the kid doc.
//   node scripts/reading-live-probe.mjs --project <gcp-project-id> [--url https://reading.rezzed.ai]
// Needs application default credentials with Firestore read/write on the project, and system Chrome. Run it after a Reading
// deploy. Exit 0 = pass, 1 = fail, 2 = bad usage.
//
// It creates a throwaway family with two kids. The digits kid types a first name and gets the keypad, never the picture grid
// (locked screen). The pictures kid taps a tile seeded in storage with kind 'pictures' (locked screen), then reading/access is
// turned on and they sign in again (the rack with their gems). It checks both kid docs are byte-equal as canonical JSON. Then the
// pictures kid opens book 1 and makes one first-try pause (gems and reading/state's earned rise by 2), access goes off with the
// next pause open (locked screen, nothing paid) and the kid doc is equal except game.gems. It cleans up and checks
// meta/parentCount is back. It expects the legacy sign-in screen (config/app.signin2 not set). Creating and cleaning up are
// deploy-probe's own helpers. It touches no real family.

import { randomBytes, randomInt } from 'node:crypto';
import { buildDocs, cleanup, create, hashPin, makeProbe, parseArgs as parseDeployArgs } from './deploy-probe.mjs';

export const GEMS = 37;
const LIVE = 'https://reading.rezzed.ai/';

/** What one first-try pause pays (reading/src/engine/constants.ts TAP_GEMS). */
const FIRST_TRY = 2;
/** How long a paid pause has to reach the server: 40 looks, half a second apart. */
const LOOKS = 40;

export function parseArgs(argv) {
  return parseDeployArgs(argv.includes('--url') ? argv : [...argv, '--url', LIVE]);
}

/** JSON with object keys sorted at every depth. Firestore Timestamps serialize through their own fields. */
export function canonicalJson(value) {
  return JSON.stringify(value, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
}

export const makePicture = () => Array.from({ length: 4 }, () => 'abcdefghi'[randomInt(9)]).join('');

/** The second kid, who has a digit PIN only. It lives under the same throwaway family, so cleanup removes it. */
export const digitsKid = (p) => ({ ...p, kidId: `${p.kidId}-digits`, name: `${p.name}d`, nameKey: `${p.nameKey}d` });

/**
 * deploy-probe's docs, plus a picture PIN on the pinIndex row and a gem count the rack has to show, plus the digits kid's doc
 * and pinIndex row. The digits kid gets no nameKeys claim: sign-in finds a name through pinIndex, and cleanup knows one claim.
 */
export function readingDocs(p, picture, now = Date.now(), salt = randomBytes(16)) {
  const digits = buildDocs(digitsKid(p), now).filter(([path]) => path.includes('/kids/'));
  const pictures = buildDocs(p, now).map(([path, data]) => {
    if (path.startsWith('pinIndex/')) return [path, { ...data, pic: { salt: salt.toString('hex'), hash: hashPin(picture, salt).toString('hex'), updatedAt: now } }];
    if (path.includes('/kids/')) return [path, { ...data, hasPicturePin: true, game: { ...data.game, gems: GEMS } }];
    return [path, data];
  });
  return [...pictures, ...digits];
}

/**
 * The probe itself, with the browser passed in: `visit({ name, picture })` or `visit({ name, pin })` signs in on the site and
 * resolves with { screen: 'locked' | 'rack' | 'grid', gems? }. `play({ name, picture }, { paid, off })` makes a first-try pause
 * in book 1, awaits `paid`, opens a second pause, awaits `off`, answers it and resolves with the screen that follows.
 */
export async function readingProbe({ db, visit, play, p = makeProbe(), picture = makePicture(), log = () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const problems = [];
  const kidPath = `families/${p.familyUid}/kids/${p.kidId}`;
  const countOf = async () => Number((await db.doc('meta/parentCount').get()).data()?.count ?? 0);
  const digits = digitsKid(p);
  const kidJson = async () => canonicalJson(await Promise.all([kidPath, `families/${p.familyUid}/kids/${digits.kidId}`].map(async (path) => (await db.doc(path).get()).data())));
  const countBefore = await countOf();
  const made = { createdCount: false, countAdded: false };
  try {
    await create(db, readingDocs(p, picture), made);
    const before = await kidJson();
    log('seeded throwaway parent, family, a pictures kid and a digits kid');

    const typed = await visit({ name: digits.name, pin: digits.pin });
    if (typed.screen !== 'locked') problems.push(`digits kid: got ${typed.screen}, want locked`);

    const off = await visit({ name: p.name, picture });
    if (off.screen !== 'locked') problems.push(`no access doc: got ${off.screen}, want locked`);

    await db.doc(`${kidPath}/reading/access`).set({ on: true, at: new Date() });
    const on = await visit({ name: p.name, picture });
    if (on.screen !== 'rack') problems.push(`access on: got ${on.screen}, want rack`);
    else if (on.gems !== String(GEMS)) problems.push(`access on: gems read "${on.gems}", want ${GEMS}`);

    if ((await kidJson()) !== before) problems.push('kid doc changed during the sign-ins');

    const data = async (path) => (await db.doc(path).get()).data();
    const gems = async () => (await data(kidPath)).game.gems;
    const earned = async () => (await data(`${kidPath}/reading/state`))?.readingGemsToday?.earned ?? 0;
    const kidBefore = await data(kidPath);
    const want = GEMS + FIRST_TRY;
    const after = await play(
      { name: p.name, picture },
      {
        paid: async () => {
          for (let i = 0; i < LOOKS && (await gems()) !== want; i++) await wait(500);
          if ((await gems()) !== want) problems.push(`first-try pause: gems ${await gems()}, want ${want}`);
          if ((await earned()) !== FIRST_TRY) problems.push(`first-try pause: earned today ${await earned()}, want ${FIRST_TRY}`);
        },
        off: () => db.doc(`${kidPath}/reading/access`).set({ on: false, at: new Date() }),
      },
    );
    if (after.screen !== 'locked') problems.push(`access off: got ${after.screen}, want locked`);
    if ((await gems()) !== want) problems.push(`access off: gems ${await gems()}, want ${want}`);
    const kidAfter = await data(kidPath);
    if (canonicalJson({ ...kidAfter, game: { ...kidAfter.game, gems: GEMS } }) !== canonicalJson(kidBefore)) problems.push('kid doc changed beyond game.gems during the pauses');
  } catch (e) {
    problems.push(`probe error: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    try {
      await cleanup(db, p, made);
      const countAfter = await countOf();
      if (countAfter !== countBefore) problems.push(`meta/parentCount is ${countAfter}, was ${countBefore}`);
    } catch (e) {
      problems.push(`cleanup failed: ${e instanceof Error ? e.message : String(e)} (look for parents/${p.familyUid} and fix the count by hand)`);
    }
  }
  return { ok: problems.length === 0, problems };
}

/** The storage a device holds after a pictures kid signed in on it. */
export const pictureTile = (name) => ({
  'mathquest:v1:device-tiles': JSON.stringify([{ username: name.toLowerCase(), hero: 'knight', color: 'blue', kind: 'pictures' }]),
  'reading:v1:tileKinds': JSON.stringify({ [name.toLowerCase()]: 'pictures' }),
});

/** A fresh browser context, so each one is a device that has never signed in, apart from a seeded tile. */
async function onNewDevice(browser, url, { name, picture, pin }, use) {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  try {
    if (picture) await context.addInitScript((items) => Object.entries(items).forEach(([k, v]) => localStorage.setItem(k, v)), pictureTile(name));
    const page = await context.newPage();
    await page.goto(url);
    if (picture) {
      await page.getByTestId('tile').click();
      for (const letter of picture) await page.locator(`.picture-key[data-icon="${letter.charCodeAt(0) - 97}"]`).click();
    } else {
      await page.getByLabel('First name').fill(name);
      await page.getByRole('button', { name: 'Next' }).click();
      await page.locator('.keypad').or(page.getByTestId('picture-pad')).waitFor({ timeout: 30_000 });
      if (await page.getByTestId('picture-pad').isVisible()) return { screen: 'grid' };
      for (const digit of pin) await page.locator('.keypad .key', { hasText: new RegExp(`^${digit}$`) }).click();
    }
    await page.getByTestId('locked').or(page.getByTestId('rack')).waitFor({ timeout: 30_000 });
    return await use(page);
  } finally {
    await context.close();
  }
}

export function browserVisit(browser, url) {
  return (who) =>
    onNewDevice(browser, url, who, async (page) => {
      if (await page.getByTestId('locked').isVisible()) return { screen: 'locked' };
      return { screen: 'rack', gems: (await page.getByTestId('gems').innerText()).trim() };
    });
}

/** Opens book 1 and resolves at its first pause, with a function that taps the right picture. */
async function openPause(page) {
  await page.getByTestId('book-01-rex-can-hop').click();
  await page.getByRole('button', { name: 'Read!' }).click();
  await page.getByTestId('pause').waitFor({ timeout: 60_000 });
  const word = (await page.getByTestId('word-slot').innerText()).replace(/\s/g, '').toLowerCase();
  return () => page.locator(`[data-testid="choice"][data-word="${word}"]`).click();
}

/**
 * Two devices, one pause each: a new reader's book has 1 pause, so the pause made with access off is the first one of the
 * next opening, on a card the server now has.
 */
export function browserPlay(browser, url) {
  return async (who, { paid, off }) => {
    await onNewDevice(browser, url, who, async (page) => {
      await (await openPause(page))();
      await paid();
    });
    return onNewDevice(browser, url, who, async (page) => {
      const tap = await openPause(page);
      await off();
      await tap();
      await page.getByTestId('locked').waitFor({ timeout: 30_000 }).catch(() => undefined);
      return { screen: (await page.getByTestId('locked').isVisible()) ? 'locked' : 'rack' };
    });
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args) {
    console.error('Usage: node scripts/reading-live-probe.mjs --project <gcp-project-id> [--url https://reading.rezzed.ai]');
    process.exit(2);
  }
  const { createRequire } = await import('node:module');
  const require = createRequire(new URL('../functions/package.json', import.meta.url));
  const { initializeApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  initializeApp({ projectId: args.project });
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ channel: 'chrome' });
  let r;
  try {
    r = await readingProbe({ db: getFirestore(), visit: browserVisit(browser, args.url), play: browserPlay(browser, args.url), log: console.error });
  } finally {
    await browser.close();
  }
  for (const m of r.problems) console.error(`FAIL ${m}`);
  console.log(`reading-live-probe ${r.ok ? 'PASS' : 'FAIL'} project=${args.project}: digits keypad, pictures tile, locked, rack, first-try pause +2, access off locks, kid docs equal but gems, cleanup (${args.url})`);
  process.exit(r.ok ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    console.log('reading-live-probe FAIL: unexpected error');
    process.exit(1);
  });
}
