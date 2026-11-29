// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Repo } from '../data/repo';
import { DEFAULT_GAME, DEFAULT_SETTINGS, type Kid, type KidGame } from '../engine/models';
import { useResumeGems } from './useResumeGems';

// Coming back to the front reads the kid from the server and shows its gems (plan D1). Made-up fixtures.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const kid = (gems: number): Kid => ({ id: 'kid-kip', name: 'Kip', createdAt: 1, settings: { ...DEFAULT_SETTINGS }, game: { ...DEFAULT_GAME, gems } });

let visibility: DocumentVisibilityState = 'visible';
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
const fire = (state: DocumentVisibilityState) =>
  act(async () => {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 0));
  });

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

function mount(over: { read?: () => Promise<Kid | null>; screen?: string; kidId?: string | null } = {}) {
  const getKid = vi.fn();
  const getKidFromServer = vi.fn(over.read ?? (async () => kid(44)));
  const repo = { getKid, getKidFromServer } as unknown as Repo;
  const shows = { current: 0 };
  const showGame = vi.fn((_id: string, _game: KidGame) => void shows.current++);
  function Probe({ screen }: { screen: string }) {
    useResumeGems(repo, over.kidId === undefined ? 'kid-kip' : over.kidId, screen, showGame, shows);
    return null;
  }
  root = createRoot(document.createElement('div'));
  const render = (screen: string) => act(() => root!.render(createElement(Probe, { screen })));
  render(over.screen ?? 'home');
  return { getKid, getKidFromServer, showGame, shows, render };
}

describe('useResumeGems', () => {
  it('reads the kid from the server once on return to front and shows its gems', async () => {
    const m = mount();
    await fire('visible');
    expect(m.getKidFromServer).toHaveBeenCalledTimes(1);
    expect(m.getKidFromServer).toHaveBeenCalledWith('kid-kip');
    expect(m.showGame).toHaveBeenCalledWith('kid-kip', expect.objectContaining({ gems: 44 }));
  });

  it('does nothing when the app is hidden, or with no kid on screen', async () => {
    const m = mount();
    await fire('hidden');
    expect(m.getKidFromServer).not.toHaveBeenCalled();
    act(() => root!.unmount());
    const none = mount({ kidId: null });
    await fire('visible');
    expect(none.getKidFromServer).not.toHaveBeenCalled();
  });

  it('does nothing on a run or its summary', async () => {
    for (const screen of ['run', 'summary']) {
      const m = mount({ screen });
      await fire('visible');
      expect(m.getKidFromServer, screen).not.toHaveBeenCalled();
      act(() => root!.unmount());
      root = null;
    }
  });

  it('drops a read that a run started during', async () => {
    let give!: (k: Kid) => void;
    const m = mount({ read: () => new Promise<Kid>((r) => (give = r)) });
    await fire('visible');
    m.render('run');
    await act(async () => give(kid(44)));
    expect(m.showGame).not.toHaveBeenCalled();
  });

  it('drops a read that is older than something shown since', async () => {
    let give!: (k: Kid) => void;
    const m = mount({ read: () => new Promise<Kid>((r) => (give = r)) });
    await fire('visible');
    m.shows.current++; // a transaction result went on screen
    await act(async () => give(kid(40)));
    expect(m.showGame).not.toHaveBeenCalled();
  });

  it('leaves the screen as it was when the server read fails, and reads no cache', async () => {
    const m = mount({ read: async () => Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' })) });
    await fire('visible');
    expect(m.getKidFromServer).toHaveBeenCalledTimes(1);
    expect(m.showGame).not.toHaveBeenCalled();
    expect(m.getKid).not.toHaveBeenCalled();
  });
});

describe('in the app', () => {
  beforeEach(() => {
    visibility = 'visible';
    localStorage.clear();
    sessionStorage.clear();
    window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as never;
  });

  it('shows the new total on Home after a return to front, without a reload', async () => {
    const { App } = await import('../App');
    const stored = (gems: number) => localStorage.setItem('mathquest:v1:kids', JSON.stringify([kid(gems)]));
    stored(42);
    localStorage.setItem('mathquest:v1:family', JSON.stringify({ pinHash: 'x', createdAt: 1 }));
    const host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    await act(async () => root!.render(createElement(App)));
    await settle();
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Kip'));
    expect(button, host.textContent ?? '').toBeDefined();
    await act(async () => button!.click());
    await settle();
    expect(host.textContent).toContain('42');
    stored(44);
    await fire('visible');
    await settle();
    expect(host.textContent).toContain('44');
    host.remove();
  });
});
