import { expect, test, type Page } from '@playwright/test';

// Shared by the Rack button specs (Chrome and WebKit). Not a spec: Playwright runs only *.e2e.ts. Reading in local mode.
export const READING = `http://localhost:${Number(process.env.E2E_READING_LOCAL_PORT) || 5196}/`;
export const KID = 'local-kid';
export const BOOK = '01-rex-can-hop';

const card = (wordId: string) => ({
  wordId, ladderStep: 1, cleanSessionsAtStep: 0, learned: false, firstTryDays: [],
  fsrs: { due: 0, stability: 1, difficulty: 5, elapsed_days: 0, scheduled_days: 1, learning_steps: 0, reps: 1, lapses: 0, state: 2, last_review: 0 },
  stats: { pauses: 1, firstTry: 1, afterTryAgain: 0, afterHelp: 0, noTap: 0 },
});
/** Book 1 with one known word, "run". */
const CARDS = { [`reading:v1:${KID}:cards`]: JSON.stringify({ 'w-run': card('w-run') }) };

/** `silent`: the voice sends no event at all, so the narrator's own estimate moves the highlight. */
export async function open(page: Page, { silent = false } = {}) {
  await page.addInitScript(([seed, quiet]) => {
    const w = window as unknown as { __speech: string[] };
    w.__speech = [];
    class Utterance {
      onboundary = null;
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
          w.__speech.push(`speak:${u.text}`);
          if (!quiet) setTimeout(() => u.onend?.(), 0);
        },
        cancel: () => w.__speech.push('cancel'),
        getVoices: () => [],
        addEventListener() {},
        removeEventListener() {},
      },
    });
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      for (const [k, v] of Object.entries(seed as Record<string, string>)) localStorage.setItem(k, v);
    }
  }, [CARDS, silent] as const);
  await page.goto(READING);
}

export const startBook = async (page: Page) => {
  await page.getByTestId(`book-${BOOK}`).click();
  await page.getByRole('button', { name: 'Read!' }).click();
};
export const button = (page: Page) => page.getByRole('button', { name: 'Hold to go to the rack' });
export const place = (page: Page) =>
  page.evaluate(([kid, book]) => JSON.parse(localStorage.getItem('reading:v1:places') ?? 'null')?.kids[kid!]?.[book!] ?? null, [KID, BOOK]);
/** Puts the pointer on the middle of the button and presses it. Resolves with that point. */
export async function press(page: Page) {
  const b = (await button(page).boundingBox())!;
  const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  return at;
}

/** The hold itself, with real time and real pointer events: the same in Chrome and in WebKit. */
export function holdTests() {
  const reading = async (page: Page) => {
    await open(page, { silent: true });
    await startBook(page);
    await expect(page.getByTestId('page')).toHaveAttribute('data-page', '1');
  };

  test('a short tap during narration says nothing, the highlight goes on and the page stays', async ({ page }) => {
    await reading(page);
    const lit = () => page.locator('.story span').evaluateAll((all) => all.findIndex((s) => s.className === 'lit'));
    await expect.poll(lit).toBe(0);
    const speech = () => page.evaluate(() => (window as unknown as { __speech: string[] }).__speech.slice());
    const before = await speech();
    await press(page);
    await page.mouse.up();
    await expect(page.locator('.hold-hint')).toBeVisible();
    await expect(page.locator('.hold-hint')).toHaveAttribute('aria-label', 'Hold to go to the rack');
    expect(await speech()).toEqual(before);
    await expect.poll(lit).toBeGreaterThan(0);
    await expect(page.getByTestId('page')).toHaveAttribute('data-page', '1');
  });

  test('a release at 800 ms does not leave', async ({ page }) => {
    await reading(page);
    await press(page);
    await page.waitForTimeout(800);
    await page.mouse.up();
    await page.waitForTimeout(800);
    await expect(page.getByTestId('rack')).toHaveCount(0);
    expect(await place(page)).toBeNull();
  });

  test('a drift of 41 px does not leave', async ({ page }) => {
    await reading(page);
    const at = await press(page);
    await page.mouse.move(at.x + 41, at.y);
    await page.waitForTimeout(1600);
    await page.mouse.up();
    await expect(page.getByTestId('rack')).toHaveCount(0);
    expect(await place(page)).toBeNull();
  });

  test('a hold of 1.2 s leaves, and Read! opens the book at that page', async ({ page }) => {
    await reading(page);
    await press(page);
    await expect(page.getByTestId('rack')).toBeVisible({ timeout: 4000 });
    await page.mouse.up();
    expect(await place(page)).toMatchObject({ page: 0, gems: 0, pause: null });
    await startBook(page);
    await expect(page.getByTestId('page')).toHaveAttribute('data-page', '1');
    expect(await place(page)).toBeNull();
  });
}
