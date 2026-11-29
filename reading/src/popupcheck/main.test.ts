// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The popup check page (step 0 of the Reading grown-ups plan): one Google popup sign-in, held in memory, then signed out.
const fb = vi.hoisted(() => ({
  auth: { name: 'auth', authStateReady: vi.fn(async (): Promise<void> => undefined) },
  initializeApp: vi.fn(() => ({})),
  initializeAuth: vi.fn(),
  signInWithPopup: vi.fn(),
  signOut: vi.fn(async () => undefined),
  signInWithRedirect: vi.fn(),
}));
vi.mock('firebase/app', () => ({ initializeApp: fb.initializeApp }));
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {
    setCustomParameters() {}
  },
  browserPopupRedirectResolver: 'popup-resolver',
  inMemoryPersistence: 'memory',
  initializeAuth: fb.initializeAuth,
  signInWithPopup: fb.signInWithPopup,
  signOut: fb.signOut,
  signInWithRedirect: fb.signInWithRedirect,
}));

const FILE = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const html = () => FILE('reading/popup-check/index.html');
const secret = { user: { email: 'someone@example.com', uid: 'uid-123', displayName: 'Some Name' } };

async function open() {
  vi.resetModules();
  document.body.innerHTML = /<body>([\s\S]*)<\/body>/.exec(html())![1]!.replace(/<script[\s\S]*?<\/script>/g, '');
  await import('./main');
  await settle();
}
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const button = () => document.querySelector('button')!;
const result = () => document.querySelector('#result')!.textContent;
const tap = async () => {
  button().click();
  await settle();
};
const standalone = (value: boolean | undefined) => Object.defineProperty(navigator, 'standalone', { configurable: true, value });

beforeEach(() => {
  vi.clearAllMocks();
  fb.initializeAuth.mockReturnValue(fb.auth);
  window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia;
});
afterEach(() => standalone(undefined));

describe('popup check page', () => {
  it('starts Auth in memory with the popup resolver, and no database for the app', async () => {
    Object.defineProperty(window, 'indexedDB', { configurable: true, value: {} });
    await open();
    expect(fb.initializeAuth.mock.calls).toEqual([[{}, { persistence: 'memory', popupRedirectResolver: 'popup-resolver' }]]);
    expect(window.indexedDB).toBeUndefined();
    expect(fb.signInWithPopup).not.toHaveBeenCalled();
  });

  it('opens the popup inside the tap itself, with no await before it', async () => {
    fb.signInWithPopup.mockReturnValue(new Promise(() => undefined));
    await open();
    button().click();
    expect(fb.signInWithPopup).toHaveBeenCalledTimes(1);
  });

  it('says Loading with the button off until Auth is ready, so no tap lands before the sign-in frame', async () => {
    let ready!: () => void;
    fb.auth.authStateReady.mockReturnValueOnce(new Promise<void>((r) => (ready = r)));
    await open();
    expect([result(), button().disabled]).toEqual(['Loading', true]);
    await tap();
    expect(fb.signInWithPopup).not.toHaveBeenCalled();
    ready();
    await settle();
    expect([result(), button().disabled]).toEqual(['', false]);
  });

  it('calls the popup as the first statement of the tap handler', () => {
    const code = FILE('reading/src/popupcheck/main.ts');
    const handler = /addEventListener\('click', async \(\) => \{\s*(?:\/\/[^\n]*\s*)*([^\n]+)/.exec(code)![1]!;
    expect(handler).toBe('const popup = signInWithPopup(auth, provider);');
  });

  it.each([
    [true, 'ok standalone: yes'],
    [false, 'ok standalone: no'],
  ])('after the popup shows ok (standalone %s) and signs out', async (value, line) => {
    standalone(value);
    fb.signInWithPopup.mockResolvedValue(secret);
    await open();
    await tap();
    expect(result()).toBe(line);
    expect(fb.signOut.mock.calls).toEqual([[fb.auth]]);
    expect(document.body.textContent).not.toMatch(/someone|uid-123|Some Name/);
  });

  it('reads standalone from the display mode too', async () => {
    window.matchMedia = vi.fn((q: string) => ({ matches: q === '(display-mode: standalone)' })) as unknown as typeof window.matchMedia;
    fb.signInWithPopup.mockResolvedValue(secret);
    await open();
    await tap();
    expect(result()).toBe('ok standalone: yes');
  });

  it('shows only the error code of a rejected popup, and never redirects', async () => {
    fb.signInWithPopup.mockRejectedValue(Object.assign(new Error('blocked for someone@example.com'), { code: 'auth/popup-blocked' }));
    await open();
    await tap();
    expect(result()).toBe('auth/popup-blocked');
    expect(fb.signInWithRedirect).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('someone');
    expect(button().disabled).toBe(false);
  });

  it('shows "unknown" for an error with no Firebase code, and the code when Auth cannot start', async () => {
    fb.signInWithPopup.mockRejectedValue(new Error('someone@example.com'));
    await open();
    await tap();
    expect(result()).toBe('unknown');
    fb.initializeAuth.mockImplementation(() => {
      throw Object.assign(new Error('x'), { code: 'auth/invalid-api-key' });
    });
    await open();
    expect([result(), button().disabled]).toEqual(['auth/invalid-api-key', true]);
  });

  it('is a plain page: noindex, home-screen tags, an icon and no manifest', () => {
    const h = html();
    expect(h).toContain('<title>Popup check</title>');
    for (const tag of ['name="robots" content="noindex"', 'name="viewport"', 'name="apple-mobile-web-app-capable" content="yes"', 'name="apple-mobile-web-app-title"', 'rel="apple-touch-icon"']) expect(h).toContain(tag);
    expect(h).not.toMatch(/manifest/i);
  });

  it('imports firebase/app and firebase/auth only, and never redirects, registers or stores', () => {
    const code = FILE('reading/src/popupcheck/main.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1');
    const imports = [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)(['"])([^'"]+)\1/gm)].map((m) => m[2]);
    expect(imports.sort()).toEqual(['firebase/app', 'firebase/auth']);
    expect(code).not.toMatch(/signInWithRedirect|registerParent|getAuth\b|localStorage|sessionStorage|@mq/);
  });
});
