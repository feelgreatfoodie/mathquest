// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

// A sign-in that was replaced cannot move the screen (S2). The server calls are faked, the names made up.
const h = vi.hoisted(() => ({ auth: null as null | ((user: unknown) => void), off: [] as (() => void)[] }));

vi.mock('@mq/firebase', () => ({
  dataMode: 'firestore',
  getFirebase: () => ({ auth: {}, db: {} }),
  kidClaims: async () => ({ familyUid: 'fam', kidId: 'kid' }),
  kidOpenedByPad: () => true,
  signOutParent: async () => undefined,
  signInKid: async () => undefined,
  fetchSigninMode: async () => ({ signin2: false, pilot: false }),
  fetchPasscodeKind: async () => 'digits',
}));
vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, cb: (user: unknown) => void) => {
    h.auth = cb;
    return () => undefined;
  },
}));
vi.mock('./data/access', () => ({ readingIsOn: async () => true, accessOnServer: async () => true }));
vi.mock('./data/kidDoc', () => ({ getKidWallet: async () => ({ gems: 1, hero: 'dino', displayName: 'Zed', hasPicturePin: false }) }));
vi.mock('./data/guard', () => ({ readingGuard: () => ({ stale: false, subscribe: () => () => undefined, refresh: async () => undefined }) }));
vi.mock('./data/readingRepo', () => ({ FirestoreReadingRepo: class {}, LocalReadingRepo: class {} }));
vi.mock('./session/play', () => ({
  createPlay: async (_repo: unknown, _kid: string, opts: { onOff: () => void }) => {
    h.off.push(opts.onOff);
    return { waiting: () => 0, flush: async () => 0, hidden: () => undefined, shown: () => undefined };
  },
}));
vi.mock('./ui/Reading', () => ({ Reading: () => 'the rack' }));

import { App } from './App';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const sleep = () => act(() => new Promise<void>((r) => setTimeout(r, 20)));

describe('a replaced sign-in', () => {
  it('cannot lock the screen of the next one', async () => {
    const host = document.body.appendChild(document.createElement('div'));
    await act(async () => createRoot(host).render(createElement(App)));
    await act(async () => h.auth!({ uid: 'one' }));
    await sleep();
    await act(async () => h.auth!(null));
    await act(async () => h.auth!({ uid: 'two' }));
    await sleep();
    expect(host.textContent).toBe('the rack');
    await act(async () => h.off[0]!());
    expect(host.textContent).toBe('the rack');
    // The current one still locks.
    await act(async () => h.off[1]!());
    expect(host.textContent).not.toBe('the rack');
  });
});
