// The popup check (step 0 of the Reading grown-ups plan): does signInWithPopup work in the installed home-screen app on the
// iPad? One sign-in, held in memory, one line of result, then signed out. It writes nothing and shows no account detail.
// Removed with the next Reading deploy.
import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, browserPopupRedirectResolver, inMemoryPersistence, initializeAuth, signInWithPopup, signOut } from 'firebase/auth';

const button = document.querySelector('button')!;
const result = document.querySelector('#result')!;

/** The error code and nothing else: a message can name the account. */
const codeOf = (e: unknown): string => {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[a-z-]+\/[a-z0-9-]+$/.test(code) ? code : 'unknown';
};
const standalone = () => (navigator as { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone)').matches;

function start() {
  // The Firebase app logs a "heartbeat" to IndexedDB by itself. Hiding IndexedDB keeps this page from writing a row.
  Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined });
  // Auth starts at page load, because signInWithPopup waits for its sign-in frame and Safari drops the tap if that frame loads after it.
  const app = initializeApp({
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
    appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
  });
  const auth = initializeAuth(app, { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  button.addEventListener('click', async () => {
    // No await before this line: Safari opens a popup only inside the tap.
    const popup = signInWithPopup(auth, provider);
    button.disabled = true;
    result.textContent = '';
    try {
      await popup;
      result.textContent = `ok standalone: ${standalone() ? 'yes' : 'no'}`;
      await signOut(auth).catch(() => undefined);
    } catch (e) {
      result.textContent = codeOf(e);
    }
    button.disabled = false;
  });

  return auth.authStateReady().then(() => {
    result.textContent = '';
    button.disabled = false;
  });
}

const fail = (e: unknown) => {
  result.textContent = codeOf(e);
};
try {
  void start().catch(fail);
} catch (e) {
  fail(e);
}
