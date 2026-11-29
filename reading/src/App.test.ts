// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Reading's sign-in against Math Quest's rule, with the server calls faked. Names and passcodes are made up.
const h = vi.hoisted(() => ({
  signInKid: vi.fn(),
  fetchSigninMode: vi.fn(),
  fetchPasscodeKind: vi.fn(),
  auth: null as null | ((user: unknown) => void),
  hasPicturePin: false,
}));

vi.mock('@mq/firebase', () => ({
  dataMode: 'firestore',
  getFirebase: () => ({ auth: {}, db: {} }),
  kidClaims: async () => ({ familyUid: 'fam', kidId: 'kid' }),
  kidOpenedByPad: () => true,
  signOutParent: async () => undefined,
  signInKid: h.signInKid,
  fetchSigninMode: h.fetchSigninMode,
  fetchPasscodeKind: h.fetchPasscodeKind,
}));
vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, cb: (user: unknown) => void) => {
    h.auth = cb;
    cb(null);
    return () => undefined;
  },
}));
vi.mock('./data/access', () => ({ readingIsOn: async () => false }));
vi.mock('./data/kidDoc', () => ({ getKidWallet: async () => ({ gems: 1, hero: 'dino', displayName: 'Zed', hasPicturePin: h.hasPicturePin }) }));
vi.mock('./data/guard', () => ({ readingGuard: () => ({ stale: false, subscribe: () => () => undefined, refresh: async () => undefined }) }));

import { App } from './App';

const TILES = 'mathquest:v1:device-tiles';
let root: Root;
let host: HTMLElement;

const sleep = (ms = 0) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const $ = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T & HTMLElement>(sel);
const grid = () => $('[data-testid="picture-pad"]');
const keypad = () => $('.keypad');
const click = async (el: HTMLElement | null) => {
  if (!el) throw new Error(`nothing to click in: ${host.textContent}`);
  await act(async () => el.click());
  await sleep();
};

async function open() {
  root = createRoot(host);
  await act(async () => root.render(createElement(App)));
  await sleep();
}

async function type(value: string) {
  const input = $<HTMLInputElement>('input')!;
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click($('button[type="submit"]'));
}

async function digits(pin: string) {
  for (const d of pin) await click([...host.querySelectorAll<HTMLElement>('.key')].find((b) => b.textContent === d) ?? null);
  await sleep(200);
}

const pictures = async () => {
  for (let i = 0; i < 4; i++) await click($('.picture-key[data-icon="0"]'));
  await sleep(200);
};

const KINDS = 'reading:v1:tileKinds';
/** A remembered tile as this build writes it: the tile, and its kind under reading:v1:tileKinds. */
const tile = (kind: string, username = 'zed_reads') => {
  r1aTile(kind, username);
  localStorage.setItem(KINDS, JSON.stringify({ [username]: kind }));
};
const r1aTile = (kind: string, username = 'zed_reads') => localStorage.setItem(TILES, JSON.stringify([{ username, hero: 'dino', color: 'blue', kind }]));
const mode = (signin2: boolean) => h.fetchSigninMode.mockResolvedValue({ signin2, pilot: false });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  vi.resetAllMocks();
  h.hasPicturePin = false;
  mode(false);
  h.signInKid.mockRejectedValue(Object.assign(new Error('nope'), { code: 'functions/permission-denied' }));
  host = document.body.appendChild(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('legacy mode (config/app.signin2 not set)', () => {
  it('a typed name gets the digit keypad and never the picture grid', async () => {
    await open();
    await type('Zed');
    expect(grid()).toBeNull();
    expect(keypad()).not.toBeNull();
  });

  it('sends the name field, never the username field', async () => {
    await open();
    await type('Zed');
    await digits('4821');
    expect(h.signInKid.mock.calls).toEqual([['Zed', '4821']]);
    expect(h.fetchPasscodeKind).not.toHaveBeenCalled();
  });

  it('a digits tile gets the keypad', async () => {
    tile('digits');
    await open();
    await click($('[data-testid="tile"]'));
    expect(grid()).toBeNull();
    await digits('4821');
    expect(h.signInKid.mock.calls).toEqual([['zed_reads', '4821']]);
  });

  it('a pictures tile gets the grid, and sends the name field', async () => {
    tile('pictures');
    await open();
    await click($('[data-testid="tile"]'));
    expect(grid()).not.toBeNull();
    await pictures();
    expect(h.signInKid.mock.calls).toEqual([['zed_reads', 'aaaa']]);
  });

  it('a tile from the first Reading build (kind pictures, no stored kind) opens the keypad', async () => {
    r1aTile('pictures');
    await open();
    await click($('[data-testid="tile"]'));
    expect(grid()).toBeNull();
    await digits('4821');
    expect(h.signInKid.mock.calls).toEqual([['zed_reads', '4821']]);
  });

  it('falls back to this mode when the switch cannot be read, or takes over 2.5 s', async () => {
    h.fetchSigninMode.mockRejectedValue(new Error('offline'));
    await open();
    await type('Zed');
    expect(keypad()).not.toBeNull();
    await act(async () => root.unmount());

    h.fetchSigninMode.mockReturnValue(new Promise(() => undefined));
    await open();
    expect(host.textContent).toContain('Loading');
    await sleep(2_600);
    await type('Zed');
    expect(keypad()).not.toBeNull();
    expect(grid()).toBeNull();
  });
});

describe('signin2 mode', () => {
  beforeEach(() => mode(true));

  it('asks the kind for the typed username: digits gets the keypad and sends the username field', async () => {
    h.fetchPasscodeKind.mockResolvedValue('digits');
    await open();
    await type('Zed_Reads');
    expect(h.fetchPasscodeKind.mock.calls).toEqual([['zed_reads']]);
    expect(grid()).toBeNull();
    await digits('4821');
    expect(h.signInKid.mock.calls).toEqual([['zed_reads', '4821', 'username']]);
  });

  it('asks for a tile too, and the answer beats the tile’s stored kind', async () => {
    tile('pictures');
    h.fetchPasscodeKind.mockResolvedValue('digits');
    await open();
    await click($('[data-testid="tile"]'));
    expect(grid()).toBeNull();
    expect(keypad()).not.toBeNull();
  });

  it('pictures gets the grid', async () => {
    h.fetchPasscodeKind.mockResolvedValue('pictures');
    await open();
    await type('zed_reads');
    expect(grid()).not.toBeNull();
  });

  it('a failed kind read keeps the screen with a plain line, and shows no pad', async () => {
    h.fetchPasscodeKind.mockRejectedValue(new Error('offline'));
    await open();
    await type('zed_reads');
    expect($('[role="alert"]')?.textContent).toBe('Could not reach Math Quest. Check the internet and try again.');
    expect($('input')).not.toBeNull();
    expect(grid()).toBeNull();
    expect(keypad()).toBeNull();
  });
});

describe('after a sign-in', () => {
  const succeed = (remember: boolean) =>
    h.signInKid.mockImplementation(async () => {
      setTimeout(() => h.auth!({ uid: 'kid_kid' }), 0);
      return { remember };
    });
  const stored = () => JSON.parse(localStorage.getItem(TILES) ?? '[]') as { username: string; kind: string }[];

  it('a kid doc without hasPicturePin leaves a digits tile', async () => {
    succeed(true);
    await open();
    await type('Zed');
    await digits('4821');
    await sleep(50);
    expect(stored().map((t) => [t.username, t.kind])).toEqual([['zed', 'digits']]);
    expect(JSON.parse(localStorage.getItem(KINDS)!)).toEqual({ zed: 'digits' });
  });

  it('a kid doc with hasPicturePin: digits first, and the next open shows the grid', async () => {
    h.hasPicturePin = true;
    succeed(true);
    await open();
    await type('Zed');
    expect(grid()).toBeNull();
    await digits('4821');
    await sleep(50);
    await act(async () => root.unmount());
    await open();
    await click($('[data-testid="tile"]'));
    expect(grid()).not.toBeNull();
  });

  it('leaves no tile in school mode', async () => {
    succeed(false);
    await open();
    await type('Zed');
    await digits('4821');
    await sleep(50);
    expect(stored()).toEqual([]);
  });

  it('forgets every tile on a revoked device', async () => {
    tile('digits');
    h.signInKid.mockRejectedValue(Object.assign(new Error('This device was forgotten.'), { code: 'functions/failed-precondition' }));
    await open();
    await click($('[data-testid="tile"]'));
    await digits('4821');
    expect(stored()).toEqual([]);
    expect(localStorage.getItem(KINDS)).toBeNull();
  });
});
