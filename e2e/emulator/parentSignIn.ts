// The grown-up's sign-in through the Auth emulator's fake Google popup, shared by the emulator specs. Not a spec: Playwright
// runs only *.emulator.ts. When it fails, it attaches what the popup and the page showed, so a random red names its cause: the
// main page looks the same whether the popup was never submitted, was submitted empty, or its message never arrived.
import { expect, test, type BrowserContext, type ConsoleMessage, type Dialog, type Page, type WebError } from '@playwright/test';

const PROJECT = 'demo-e2e';
const AUTH = 'http://127.0.0.1:9099';

export interface SignIn {
  /** The test id of the grown-up door on the first screen. */
  door: 'title-grownups' | 'door-grownups';
  /** The heading that shows once the app has the session. */
  heading: string;
  /** The email of an account already in the emulator. Without it the popup makes a new, made-up one. */
  account?: string;
}

export async function parentSignIn(page: Page, { door, heading, account }: SignIn): Promise<void> {
  const watch = await watchSignIn(page.context(), page);
  try {
    await page.goto('/');
    await page.getByTestId(door).click();
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: /sign in with google/i }).click();
    const popup = await popupPromise;
    watch.popup = popup;
    await popup.waitForLoadState('domcontentloaded');
    if (account) await popup.getByText(account).click({ timeout: 20_000 });
    else {
      // The widget can open on its account list or straight on the form. Click through to the form either way.
      const auto = popup.getByRole('button', { name: /auto-generate/i });
      await expect(async () => {
        if (!(await auto.isVisible())) await popup.getByText(/add new account/i).click({ timeout: 1_500 });
        await expect(auto).toBeVisible({ timeout: 1_500 });
      }).toPass({ timeout: 20_000 });
      await auto.click();
      await popup.getByRole('button', { name: /sign in with google/i }).click();
    }
    await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 20_000 });
  } catch (e) {
    // The report never replaces the failure it describes.
    await watch.report().catch((r: Error) => console.warn('parentSignIn: no report', r.message));
    throw e;
  } finally {
    watch.stop();
  }
}

/** Records the two consoles from before the popup exists. Nothing is attached unless report() is called. */
async function watchSignIn(context: BrowserContext, page: Page) {
  const lines: { from: Page | null; text: string }[] = [];
  const onConsole = (m: ConsoleMessage) => void lines.push({ from: m.page(), text: `${m.type()}: ${m.text()}` });
  const onError = (w: WebError) => void lines.push({ from: w.page(), text: `uncaught: ${w.error().message}` });
  // The emulator's widget reports its own failures with alert(). Dismissing is what Playwright does with no listener.
  const onDialog = (d: Dialog) => {
    lines.push({ from: d.page(), text: `${d.type()}: ${d.message()}` });
    void d.dismiss().catch(() => undefined);
  };
  context.on('console', onConsole);
  context.on('weberror', onError);
  context.on('dialog', onDialog);
  // Observers only, in every frame: was the popup's form submitted, and did its message reach the app's auth frame?
  await context.addInitScript(() => {
    // The popup and the app's auth frame are both served by the Auth emulator.
    if (location.port !== '9099') return;
    document.addEventListener('submit', () => console.log('[parentSignIn] the popup form was submitted'), true);
    window.addEventListener('message', (e) => {
      if ((e.data as { eventType?: string } | null)?.eventType === 'sendAuthEvent') console.log('[parentSignIn] the auth frame got the popup message');
    });
  });
  const watch = {
    popup: null as Page | null,
    stop() {
      context.off('console', onConsole);
      context.off('weberror', onError);
      context.off('dialog', onDialog);
    },
    async report() {
      const popup = watch.popup;
      const open = popup !== null && !popup.isClosed();
      const accounts = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:batchGet?maxResults=10`, { headers: { Authorization: 'Bearer owner' } })
        .then(async (r) => String(((await r.json()) as { users?: unknown[] }).users?.length ?? 0))
        .catch((e: Error) => `unknown (${e.message})`);
      const user = await page
        .evaluate(
          () =>
            new Promise<string>((resolve) => {
              const req = indexedDB.open('firebaseLocalStorageDb');
              req.onerror = () => resolve('unknown');
              req.onsuccess = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('firebaseLocalStorage')) return resolve('no user');
                const keys = db.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').getAllKeys();
                keys.onerror = () => resolve('unknown');
                keys.onsuccess = () => resolve(keys.result.some((k) => String(k).startsWith('firebase:authUser:')) ? 'signed in' : 'no user');
              };
            }),
        )
        .catch((e: Error) => `unknown (${e.message})`);
      const field = open ? await popup.locator('#email-input').inputValue({ timeout: 1_000 }).catch(() => '(no field)') : '';
      const text = open ? await popup.locator('body').innerText({ timeout: 2_000 }).catch((e: Error) => `unreadable (${e.message})`) : '';
      const said = (mine: boolean) => lines.filter((l) => (l.from === page) !== mine).map((l) => l.text).join('\n') || '(nothing)';
      const info = test.info();
      const attach = (name: string, body: string) => info.attach(name, { body, contentType: 'text/plain' });
      await attach(
        'sign-in-state.txt',
        [
          `popup: ${popup === null ? 'never opened' : open ? 'open' : 'closed'}`,
          `popup url: ${popup?.url() ?? '-'}`,
          `popup email field: ${open ? JSON.stringify(field) : '-'}`,
          `page auth state: ${user}`,
          `accounts in the Auth emulator: ${accounts}`,
        ].join('\n'),
      );
      await attach('popup-text.txt', text || '(popup not open)');
      await attach('popup-console.txt', said(true));
      await attach('page-console.txt', said(false));
      if (open) await info.attach('popup.png', { body: await popup.screenshot({ timeout: 5_000 }), contentType: 'image/png' });
    },
  };
  return watch;
}
